package main

// The internals board: every tuios system is a building on a circuit board,
// every feature is a lit window on it, edges between systems are traces on
// the floor, and a traced flow is a packet that runs along them.

const (
	maxSys  = 64
	maxSeg  = 2048
	maxFeat = 4096
)

// cam slots used by the board.
const (
	cBoard    = 45 // 1 draws the board instead of the city
	cPacketX  = 46
	cPacketZ  = 47
	cPacketOn = 48
	cSearch   = 49 // 1 while a search filters the windows
)

const cPacketY = 50

var (
	// sysB: 12 floats per system: x, z, w, d, h, colour slot, first feature,
	// feature count, label offset, label length, state (0 normal, 1 dim,
	// 2 lit, 4 a layer slab with no windows), base height.
	sysB [maxSys * 12]float32
	// segB: 6 floats per trace segment: x0, z0, x1, z1, colour slot, state
	// (0 normal, 1 dim, 2 lit).
	segB [maxSeg * 6]float32
	// featB: one byte per feature: 0 normal, 1 dim, 2 lit.
	featB [maxFeat]uint8

	nSys, nSeg, nFeat int
)

//go:wasmexport setBoard
func setBoard(s, g, f int32) {
	nSys, nSeg, nFeat = clampi(int(s), 0, maxSys), clampi(int(g), 0, maxSeg), clampi(int(f), 0, maxFeat)
}

func sysID(i int) int32  { return int32(500000 + i) }
func featID(i int) int32 { return int32(600000 + i) }

// boardFloor marks the board with a dot every two units and a brighter
// cross where two lines of the grid meet every ten.
func boardFloor() {
	col := pal[pSurface1]
	for gx := -40; gx <= 40; gx++ {
		for gz := -30; gz <= 30; gz++ {
			sx, sy, dz := project(v3(float32(gx)*2, 0, float32(gz)*2))
			c, r, si, ok := cellOf(sx, sy)
			if !ok || dz <= 0 || (sid[si] != 0 && depth[si] < dz) {
				continue
			}
			g := byte(gDot)
			if gx%5 == 0 && gz%5 == 0 {
				g = '+'
			}
			put(c, r, g, mix(pal[pBase], col, clamp(1-dz/160, 0.15, 1)), noBG, 0)
		}
	}
}

func traces(t float32) {
	for i := 0; i < nSeg; i++ {
		s := segB[i*6 : i*6+6]
		if s[5] == 3 {
			continue
		}
		col := shade(pal[int(s[4])&31], 0.7)
		switch s[5] {
		case 1:
			col = pal[pSurface1]
		case 2:
			col = pal[int(s[4])&31]
		}
		traceLine(v3(s[0], 0, s[1]), v3(s[2], 0, s[3]), col, s[5] == 2, t)
	}
}

// traceLine draws a floor segment as box-drawing glyphs, so it stays one
// cell wide at any distance. A lit trace carries a pulse along it.
func traceLine(a, b vec3, col uint32, lit bool, t float32) {
	ax, ay, az := project(a)
	bx, by, bz := project(b)
	if az <= 0 && bz <= 0 {
		return
	}
	// pick the glyph from the slope of the segment on screen
	dx, dy := bx-ax, (by-ay)/2
	g := byte(gHLine)
	switch {
	case abs(dy) > abs(dx)*2.4:
		g = gVLine
	case abs(dy) > abs(dx)*0.42:
		if (dy > 0) == (dx > 0) {
			g = '\\'
		} else {
			g = '/'
		}
	}
	n := int(max(abs(bx-ax), abs(by-ay)/2)) + 1
	n = min(n, 600)
	for k := 0; k <= n; k++ {
		f := float32(k) / float32(n)
		p := a.add(b.sub(a).mul(f))
		sx, sy, dz := project(p)
		c, r, si, ok := cellOf(sx, sy)
		if !ok || dz <= 0 || (sid[si] != 0 && depth[si] < dz-0.05) {
			continue
		}
		cc := col
		if lit {
			ph := f*6 - t*3
			ph -= float32(int(ph))
			if ph < 0 {
				ph++
			}
			if ph < 0.15 {
				cc = pal[pText]
			}
		}
		put(c, r, g, cc, noBG, 0)
	}
}

func abs(x float32) float32 {
	if x < 0 {
		return -x
	}
	return x
}

func buildings(hover, sel int32) {
	search := cam[cSearch] > 0.5
	for i := 0; i < nSys; i++ {
		s := sysB[i*12 : i*12+12]
		x, z, w, d, h := s[0], s[1], s[2]/2, s[3]/2, s[4]
		y0 := s[11]
		col := pal[int(s[5])&31]
		id := sysID(i)
		state := s[10]
		if state == 4 {
			// a layer of the stack: a flat slab the towers stand on
			box(v3(x-w, y0-0.5, z-d), v3(x+w, y0, z+d), mix(pal[pBase], col, 0.3), int32(490000+i))
			continue
		}
		if state == 1 {
			col = mix(col, pal[pSurface0], 0.6)
		}
		if hover == id || sel == id {
			col = mix(col, pal[pText], 0.25)
		}
		// a low plinth, like the body of a chip, then the tower on it
		box(v3(x-w-0.3, y0, z-d-0.3), v3(x+w+0.3, y0+0.3, z+d+0.3), shade(col, 0.55), id)
		box(v3(x-w, y0+0.3, z-d), v3(x+w, y0+0.3+h, z+d), shade(col, 0.85), id)
		windows(i, x, z, w, d, h, y0, col, state, search, hover, sel)
	}
}

// windows lays the system's features out as lit windows, round the four
// faces of the tower from the bottom up.
func windows(i int, x, z, w, d, h, y0 float32, col uint32, state float32, search bool, hover, sel int32) {
	first, n := int(sysB[i*12+6]), int(sysB[i*12+7])
	const step, size, out = 0.62, 0.36, 0.06
	nx, nz := max(1, int(2*w/step)), max(1, int(2*d/step))
	ny := max(1, int((h-0.2)/step))
	per := 2*nx + 2*nz
	lit := pal[pYellow]
	for k := 0; k < n && k < per*ny; k++ {
		f := first + k
		if f >= nFeat {
			break
		}
		row, j := k/per, k%per
		y := y0 + 0.3 + 0.25 + float32(row)*step
		wc := lit
		switch {
		case featID(f) == hover || featID(f) == sel:
			wc = pal[pText]
		case featB[f] == 2:
			wc = pal[pPeach]
		case featB[f] == 1 || state == 1 || (search && featB[f] != 2):
			wc = shade(col, 0.5)
		}
		var p0, p1 vec3
		switch {
		case j < nx: // the -z face
			u := x - w + step/2 + float32(j)*step
			p0, p1 = v3(u-size/2, y, z-d-out), v3(u+size/2, y+size, z-d)
		case j < nx+nz: // the +x face
			u := z - d + step/2 + float32(j-nx)*step
			p0, p1 = v3(x+w, y, u-size/2), v3(x+w+out, y+size, u+size/2)
		case j < 2*nx+nz: // the +z face
			u := x + w - step/2 - float32(j-nx-nz)*step
			p0, p1 = v3(u-size/2, y, z+d), v3(u+size/2, y+size, z+d+out)
		default: // the -x face
			u := z + d - step/2 - float32(j-2*nx-nz)*step
			p0, p1 = v3(x-w-out, y, u-size/2), v3(x-w, y+size, u+size/2)
		}
		box(p0, p1, wc, featID(f))
	}
}

func packet(t float32) {
	if cam[cPacketOn] < 0.5 {
		return
	}
	x, z := cam[cPacketX], cam[cPacketZ]
	pulse := 0.5 + 0.5*sin(t*8)
	y := cam[cPacketY]
	box(v3(x-0.6, y, z-0.6), v3(x+0.6, y+1.2, z+0.6), mix(pal[pPeach], pal[pText], pulse*0.6), 0)
}

// packetMark draws the packet as a glyph too, so it reads at any distance.
func packetMark(t float32) {
	if cam[cPacketOn] < 0.5 {
		return
	}
	sx, sy, z := project(v3(cam[cPacketX], cam[cPacketY]+0.6, cam[cPacketZ]))
	c, r, ok := visible(sx, sy, z)
	if !ok {
		return
	}
	col := pal[pPeach]
	if int(t*6)%2 == 0 {
		col = pal[pText]
	}
	put(c, r, gStar4, col, pal[pCrust], 0)
}

func boardPanes(hover, sel int32) {
	for i := 0; i < nSys; i++ {
		s := sysB[i*12 : i*12+12]
		off, ln := int(s[8]), int(s[9])
		if s[10] == 4 || ln <= 0 {
			continue
		}
		if nameplate(i, s, hover, sel) {
			continue
		}
		if s[10] == 0 && hover != sysID(i) && sel != sysID(i) {
			continue // a tower with no room for its plate stays unlabelled until hovered
		}
		lift := float32(1.6)
		if s[10] == 2 {
			lift = 3.2 // room for the packet on the roof
		}
		top := v3(s[0], s[11]+0.3+s[4]+lift, s[1])
		anchor := v3(s[0], s[11]+0.3+s[4], s[1])
		sx, sy, z := project(top)
		if z <= 0 {
			continue
		}
		ax, ay, az := project(anchor)
		id := sysID(i)
		prio := 2
		if s[10] == 2 {
			prio = 0
		} else if s[10] == 1 {
			prio = 5
		}
		queue = append(queue, queued{label: strs[off : off+ln], c: int(sx), r: int(sy / 2), z: z, id: id,
			hot: hover == id || sel == id || s[10] == 2, ac: int(ax), ar: int(ay / 2), az: az,
			border: pal[int(s[5])&31], prio: prio})
	}
}

// litStrips raises the traces of the current flow, so they read up close.
func litStrips() {
	for i := 0; i < nSeg; i++ {
		s := segB[i*6 : i*6+6]
		if s[5] != 2 {
			continue
		}
		x0, x1 := min(s[0], s[2]), max(s[0], s[2])
		z0, z1 := min(s[1], s[3]), max(s[1], s[3])
		box(v3(x0-0.2, 0, z0-0.2), v3(x1+0.2, 0.06, z1+0.2), shade(pal[int(s[4])&31], 0.6), 0)
	}
}

// Floor labels for the board: district names and bus names, drawn flat on
// the floor after the tower labels so they never cover one.
const maxBLab = 64

var (
	blabB [maxBLab * 7]float32 // x, y, z, str offset, str length, palette slot, kind
	nBLab int
)

//go:wasmexport setBoardLabels
func setBoardLabels(n int32) { nBLab = clampi(int(n), 0, maxBLab) }

func boardLabels() {
	for i := 0; i < nBLab; i++ {
		b := blabB[i*7 : i*7+7]
		off, ln := int(b[3]), int(b[4])
		if ln <= 0 || off+ln > len(strs) {
			continue
		}
		sx, sy, z := project(v3(b[0], b[1], b[2]))
		c, r, ok := visible(sx, sy, z)
		if !ok || z > 160 {
			continue
		}
		col := pal[clampi(int(b[5]), 0, len(pal)-1)]
		fg := shade(col, 0.75)
		if b[6] > 0.5 {
			fg = col // district names stand out more than bus names
		}
		if b[6] > 1.5 {
			c -= ln / 2 // kind 2: centred on the point
		}
		if _, free := claim(c-1, r, c+ln, r, -1, false); free {
			text(c, r, strs[off:off+ln], fg, noBG, 0)
		}
	}
}

// plateOn reports whether either sample of a cell shows tower i.
func plateOn(i, c, r int) bool {
	for k := 0; k < 2; k++ {
		if _, _, si, ok := cellOf(float32(c), float32(r*2+k)); ok && ownSample(i, sid[si]) {
			return true
		}
	}
	return false
}

// nameplate writes a system's name across the top of its front face, when
// the face is wide enough on screen. It reports whether it wrote it.
func nameplate(i int, s []float32, hover, sel int32) bool {
	off, ln := int(s[8]), int(s[9])
	x, z, w, d, h, y0 := s[0], s[1], s[2]/2, s[3]/2, s[4], s[11]
	y := y0 + 0.3 + h - 0.35
	lx, ly, lz := project(v3(x-w, y, z+d+0.07))
	rx, _, rz := project(v3(x+w, y, z+d+0.07))
	if lz <= 0 || rz <= 0 {
		return false
	}
	span := int(rx - lx)
	if span+3 < ln {
		return false // a plate may run a little past the face, not far
	}
	c := int(lx) + (span-ln)/2
	r := int(ly / 2)
	if r < 0 || r >= rows || c < 0 || c+ln >= cols {
		return false
	}
	// the plate must sit on this tower, not on one in front of it
	if !plateOn(i, c+ln/2, r) && !plateOn(i, c+1, r) && !plateOn(i, c+ln-2, r) {
		return false
	}
	id := sysID(i)
	fg, bg := pal[pText], pal[pCrust]
	switch {
	case hover == id || sel == id:
		bg = shade(pal[int(s[5])&31], 0.55)
	case s[10] == 1:
		fg = pal[pOverlay0]
	}
	if _, free := claim(c-1, r, c+ln, r, -1, false); !free {
		return false
	}
	text(c, r, strs[off:off+ln], fg, bg, id)
	return true
}

// ownSample reports whether a sample id is system i or one of its windows.
func ownSample(i int, id int32) bool {
	if id == sysID(i) {
		return true
	}
	first, n := int32(sysB[i*12+6]), int32(sysB[i*12+7])
	return id >= featID(int(first)) && id < featID(int(first+n))
}
