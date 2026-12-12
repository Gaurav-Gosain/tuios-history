package main

import "math"

// Tilly in 3D: the brand model, decimated by site/tools/tilly-mesh.mjs,
// rasterized into the same sample grid as the city. Seven parts move on
// their own (body, two antennas, two hands, two feet) for the walk and the
// idle bob, and the face is drawn as small quads on the screen.

const (
	cTilly3D   = 51 // 1 draws the 3D model instead of the sprite
	cTillyYaw  = 52
	cTillyRows = 53     // her height on screen, in cells
	cTillyAsp  = 54     // sample height over sample width, in pixels
	tillyID    = 400000 // + part, 400000 to 400006
	faceID     = 400010 // the face on the screen, flat sticker colours
	tillyEnd   = 400020
	maxTV      = 4096
	maxTT      = 4096
)

var (
	meshB [96 * 1024]byte

	tvN, ttN    int
	tPos        [maxTV * 3]float32
	tNor        [maxTV * 3]float32
	tPart       [maxTV]uint8
	tMat        [maxTV]uint8
	tIdx        [maxTT * 3]uint16
	tCol        [8]uint32
	tPivot      [7]vec3
	tSX, tSY    [maxTV]float32
	tSZ         [maxTV]float32
	tWX         [maxTV]vec3
	tBox        [4]int // cells: c0, r0, c1, r1 of the model this frame
	tDrawn      bool
	tillyFrameZ float32
	tAnchor     [3]float32 // feet point in samples, and the scale in samples per unit
)

// tillyPartID gives each part its own id so the outline can find where one
// part covers another. The rods get their own id.
func tillyPartID(m, part uint8) int32 {
	if m == 1 {
		return 7
	}
	return int32(part)
}

var (
	promptOn         bool
	promptC, promptR int
)

// tillyPrompt writes the ">_" on her screen once the cells are shaded.
func tillyPrompt() {
	if !tDrawn || !promptOn {
		return
	}
	put(promptC, promptR, '>', pal[pGreen], 0x313244, 0)
	put(promptC+1, promptR, '_', pal[pGreen], 0x313244, 0)
}

func isTilly(id int32) bool { return id >= tillyID && id < tillyEnd }

// Sticker colours: the shell runs from a light top to a deeper bottom.
const (
	shellTop = 0xe5cffc
	shellMid = 0xcba6f7
	shellLow = 0xa987ea
	rimCol   = 0xd9bffb
	inkCol   = 0x11111b
)

func le32(b []byte) int32 {
	return int32(uint32(b[0]) | uint32(b[1])<<8 | uint32(b[2])<<16 | uint32(b[3])<<24)
}
func le16(b []byte) int16 { return int16(uint16(b[0]) | uint16(b[1])<<8) }

//go:wasmexport setTillyMesh
func setTillyMesh(n int32) int32 {
	b := meshB[:clampi(int(n), 0, len(meshB))]
	if len(b) < 16 || string(b[:4]) != "TLY1" {
		return 0
	}
	nv, nt, np := int(le32(b[4:])), int(le32(b[8:])), int(le32(b[12:]))
	if nv > maxTV || nt > maxTT || np != 7 {
		return 0
	}
	o := 16
	for k := 0; k < 8; k++ {
		tCol[k] = uint32(b[o])<<16 | uint32(b[o+1])<<8 | uint32(b[o+2])
		o += 4
	}
	for k := 0; k < 7; k++ {
		var p [3]float32
		for c := 0; c < 3; c++ {
			bits := uint32(le32(b[o:]))
			p[c] = math.Float32frombits(bits)
			o += 4
		}
		tPivot[k] = v3(p[0], p[1], p[2])
	}
	if o+nv*10+nt*6 > len(b) {
		return 0
	}
	for k := 0; k < nv; k++ {
		for c := 0; c < 3; c++ {
			tPos[k*3+c] = float32(le16(b[o:])) / 8192
			o += 2
		}
		for c := 0; c < 3; c++ {
			tNor[k*3+c] = float32(int8(b[o])) / 127
			o++
		}
		tPart[k], tMat[k] = b[o]>>4, b[o]&15
		o++
	}
	for k := 0; k < nt*3; k++ {
		tIdx[k] = uint16(b[o]) | uint16(b[o+1])<<8
		o += 2
	}
	tvN, ttN = nv, nt
	// flatten the shell bottom so only the feet hang below it
	for k := 0; k < nv; k++ {
		if tPart[k] == 0 && tPos[k*3+1] < 0.36 {
			tPos[k*3+1] = 0.36
		}
	}
	return int32(nt)
}

// pose places model-space points for this frame: each part's own motion,
// then the body bob, then yaw and a slight look down. The angles are worked
// out once per frame in setup, so the per-vertex work has no trig.
type pose struct {
	walk, phase, idle, yaw, scale, kx float32
	at                                vec3
	ps, pc                            [7]float32 // sin and cos of each part's swing
	off                               [7]vec3    // each part's shift, the bob included
	ys, yc                            float32
}

func (q *pose) setup() {
	w, ph := q.walk, q.phase
	bob := 0.035*sin(q.idle*2.2)*(1-w) + abs(sin(ph))*0.09*w
	for part := 0; part < 7; part++ {
		k := float32(1)
		if part%2 == 0 {
			k = -1
		}
		var a float32
		var off vec3
		switch part {
		case 1, 2:
			a = k * (0.12*sin(q.idle*3+float32(part)) + 0.18*w*sin(ph*2))
		case 3, 4:
			a = k*(-0.7*w*sin(ph)) + 0.1*sin(q.idle*2)
		case 5, 6:
			s := sin(ph) * k
			off = v3(0, max(0, s)*0.16*w, s*0.24*w)
		}
		if part <= 4 {
			off.y += bob
		}
		q.ps[part], q.pc[part], q.off[part] = sin(a), cos(a), off
	}
	q.ys, q.yc = sin(q.yaw), cos(q.yaw)
}

func (q *pose) part(p vec3, part uint8) vec3 {
	s, c := q.ps[part], q.pc[part]
	switch part {
	case 1, 2: // antennas sway about z
		d := p.sub(tPivot[part])
		p = v3(d.x*c-d.y*s, d.x*s+d.y*c, d.z).add(tPivot[part])
	case 3, 4: // hands swing about x
		d := p.sub(tPivot[part])
		p = v3(d.x, d.y*c-d.z*s, d.y*s+d.z*c).add(tPivot[part])
	}
	return q.place(p.add(q.off[part]))
}

func (q *pose) place(p vec3) vec3 {
	x, z := p.x*q.yc+p.z*q.ys, -p.x*q.ys+p.z*q.yc
	const ps, pc = 0.17, 0.985
	y, z2 := p.y*pc+z*ps, -p.y*ps+z*pc
	return v3(x, y, z2)
}

// screen maps a placed body point to samples. She is drawn at a fixed size
// in screen space around her feet, in front of the city.
func (q *pose) screen(p vec3) (float32, float32, float32) {
	return q.at.x + p.x*q.scale*q.kx, q.at.y - p.y*q.scale, 0.05 + (2-p.z)*0.004
}

func shellColour(y float32) uint32 {
	switch {
	case y > 1.3:
		return mix(shellMid, shellTop, clamp((y-1.3)/0.55, 0, 1))
	}
	return mix(shellLow, shellMid, clamp((y-0.3)/1.0, 0, 1))
}

// tilly3D rasterizes the model. It runs in the geometry pass, before the
// cells are shaded.
func tilly3D(t float32) {
	tDrawn = false
	w := cam[cTillyX]
	if cam[cTilly3D] < 0.5 || ttN == 0 || w < 0 {
		return
	}
	ax, ay, az := project(v3(weekX(w), 0, nearZ+2.2))
	if az <= 0 && !ortho {
		return
	}
	walk := float32(0)
	if cam[cTillyWalk] > 0.5 {
		walk = 1
	}
	hc := clamp(cam[cTillyRows], 8, 40)
	sc := hc * 2 / 2.5 // the model is 2.5 units tall
	// stand beside the current week, not on it, and keep her whole body on
	// the screen
	hw := 1.3 * sc * clamp(cam[cTillyAsp], 0.5, 1.5)
	ax -= hw + 3
	for i := 0; i < min(int(cam[cOccN]), 4); i++ {
		o := cam[cOcc+i*4:]
		top := ay - 2.6*sc
		if o[0] < ax && float32(o[2])+1 > ax-hw && float32(o[1])*2 < ay && float32(o[3])*2+2 > top {
			ax = float32(o[2]) + 2 + hw // step out from behind a panel
		}
	}
	ax = clamp(ax, hw+1, float32(sw)-hw-1)
	ay = clamp(ay, 2.6*sc+2, float32(sh)-2)
	q := pose{walk: walk, phase: t * 9, idle: t, yaw: cam[cTillyYaw], scale: sc,
		kx: clamp(cam[cTillyAsp], 0.5, 1.5), at: v3(ax, ay, 0)}
	q.setup()
	tAnchor = [3]float32{ax, ay, sc}
	c0, r0, c1, r1 := 1<<30, 1<<30, -1, -1
	for k := 0; k < tvN; k++ {
		p := q.part(v3(tPos[k*3], tPos[k*3+1], tPos[k*3+2]), tPart[k])
		tWX[k] = p
		x, y, z := q.screen(p)
		tSX[k], tSY[k], tSZ[k] = x, y, z
		c0, c1 = min(c0, int(x)), max(c1, int(x))
		r0, r1 = min(r0, int(y)/2), max(r1, int(y)/2)
	}
	if c1 < 0 || c0 >= cols || r1 < 0 || r0 >= rows {
		return
	}
	for k := 0; k < ttN; k++ {
		a, b, c := int(tIdx[k*3]), int(tIdx[k*3+1]), int(tIdx[k*3+2])
		n := tWX[b].sub(tWX[a]).cross(tWX[c].sub(tWX[a])).norm()
		m := tMat[a]
		if m >= 1 && m <= 3 {
			continue // the antennas are drawn flat, see antennas
		}
		var col uint32
		switch m {
		case 0, 5: // shell and back
			yc := (tPos[a*3+1] + tPos[b*3+1] + tPos[c*3+1]) / 3
			col = shellColour(yc)
		case 4:
			col = rimCol
		case 6:
			col = 0x181825
		case 7:
			col = 0x8062cf
		case 1:
			col = 0x9399b2
		default:
			col = tCol[m]
		}
		if m != 6 {
			// soft light from the upper left; toon steps keep it a sticker
			l := clamp(n.dot(v3(-0.35, 0.6, 0.72).norm()), 0, 1)
			k := float32(0.82)
			switch {
			case l > 0.75:
				k = 1.06
			case l > 0.35:
				k = 0.95
			}
			col = shade(col, k)
		}
		tri(tSX[a], tSY[a], tSZ[a], tSX[b], tSY[b], tSZ[b], tSX[c], tSY[c], tSZ[c], col, tillyID+tillyPartID(m, tPart[a]), faceEnd)
	}
	antennas(&q)
	tillyFace(&q, t)
	tBox = [4]int{c0 - 1, r0 - 1, c1 + 1, r1 + 1}
	tDrawn = true
	tillyFrameZ = az
}

// tillyFace draws the sticker face on the screen. The screen corners are
// projected, then the face is laid out on whole samples, so the eyes and the
// prompt keep their shape at any size and do not shimmer as she bobs.
func tillyFace(q *pose, t float32) {
	x0, y0, _ := q.screen(q.part(v3(-0.75, 1.613, 0.75), 0))
	x1, y1, _ := q.screen(q.part(v3(0.75, 0.464, 0.75), 0))
	ax, ay := int(x0+0.5), int(y0+0.5)
	W, H := int(x1+0.5)-ax, int(y1+0.5)-ay
	if W < 8 || H < 7 {
		return
	}
	px := func(x, y int, col uint32) {
		x, y = ax+x, ay+y
		if x < 0 || y < 0 || x >= sw || y >= sh {
			return
		}
		i := y*sw + x
		if !isTilly(sid[i]) {
			return
		}
		sid[i], scol[i], depth[i] = faceID, col, 0.001
	}
	fill := func(xa, ya, xb, yb int, col uint32) {
		for y := ya; y < yb; y++ {
			for x := xa; x < xb; x++ {
				px(x, y, col)
			}
		}
	}
	frame := func(xa, ya, xb, yb int, line, in uint32) {
		fill(xa, ya, xb, yb, line)
		fill(xa+1, ya+1, xb-1, yb-1, in)
	}
	fr := func(f float32, n int) int { return int(f*float32(n) + 0.5) }
	// the gloss line on the top rim, one sample above the screen
	for x := 1; x < fr(0.45, W); x++ {
		px(x, -2, 0xf4ebff)
	}
	fill(0, 0, W, H, 0x181825)
	ty0, ty1 := fr(0.05, H), fr(0.58, H)
	mid := W / 2
	frame(1, ty0, mid, ty1, pal[pSky], 0x1e1e2e)
	frame(mid+1, ty0, W-1, ty1, 0x585b70, 0x313244)
	by0, by1 := ty1+1, H-1
	fill(1, by0, W-1, by1, 0x313244)

	mood := clampi(int(cam[cTillyMood]), 0, 3)
	ew := max(2, fr(0.13, W))
	eh := max(2, ty1-ty0-4)
	switch mood {
	case 2: // sleepy: a thin line
		eh = 1
	case 3: // surprised: as tall as the pane allows
		eh = ty1 - ty0 - 2
	}
	if b := t - float32(int(t/4.3))*4.3; b < 0.13 && mood != 2 {
		eh = 1 // a blink
	}
	for _, pane := range [2][2]int{{1, mid}, {mid + 1, W - 1}} {
		ex := (pane[0]+pane[1])/2 - ew/2
		ey := (ty0+ty1)/2 - eh/2
		for y := 0; y < eh; y++ {
			for x := 0; x < ew; x++ {
				corner := eh >= 4 && ew >= 3 && (y == 0 || y == eh-1) && (x == 0 || x == ew-1)
				if !corner {
					px(ex+x, ey+y, pal[pSky])
				}
			}
		}
	}
	// the lower pane: blush on both sides and the prompt in the middle
	inner := by1 - by0
	cy := by0 + inner/2
	bw := max(2, fr(0.12, W))
	fill(3, cy, 3+bw, cy+1, pal[pPink])
	fill(W-3-bw, cy, W-3, cy+1, pal[pPink])
	// the prompt is real text: a ">_" in the cell row inside the lower pane,
	// written after the cells are shaded (see tillyPrompt)
	promptOn = false
	for r := (ay + by0 + 1) / 2; r*2+1 < ay+by1; r++ {
		if r*2 >= ay+by0 {
			promptC, promptR, promptOn = ax+mid-1, r, true
			break
		}
	}
}

// antennas draws the rods as lines and the tips as round discs, in screen
// space: at cell size the mesh tips break into shards.
func antennas(q *pose) {
	for side := 0; side < 2; side++ {
		part := uint8(1 + side)
		base := q.part(v3(tPivot[part].x, tPivot[part].y, tPivot[part].z), part)
		sx := float32(1)
		if side == 0 {
			sx = -1
		}
		tip := q.part(v3(sx*0.42, 2.37, -0.08), part)
		bx, by, _ := q.screen(base)
		tx, ty, _ := q.screen(tip)
		n := int(max(abs(tx-bx), abs(ty-by))) + 1
		for k := 0; k <= n; k++ {
			u := float32(k) / float32(n)
			stamp(int(bx+(tx-bx)*u), int(by+(ty-by)*u), 0x9399b2, tillyID+7)
		}
		col := uint32(0xf9e2af)
		if side == 1 {
			col = 0x89dceb
		}
		// a round tip on whole samples, so both tips keep the same shape
		ts := clampi(int(0.34*q.scale+0.5), 3, 6)
		x0, y0 := int(tx+0.5)-ts/2, int(ty+0.5)-ts/2
		c0 := float32(ts-1) / 2
		lim := float32(ts*ts)/4 - 0.3
		for y := 0; y < ts; y++ {
			for x := 0; x < ts; x++ {
				dx, dy := float32(x)-c0, float32(y)-c0
				if dx*dx+dy*dy > lim {
					continue
				}
				c := col
				if dx+dy < -c0 {
					c = mix(col, 0xffffff, 0.35) // a highlight on the upper left
				}
				stamp(x0+x, y0+y, c, tillyID+1+int32(side))
			}
		}
	}
}

// stamp writes one Tilly sample in front of everything else.
func stamp(x, y int, col uint32, id int32) {
	if x < 0 || y < 0 || x >= sw || y >= sh {
		return
	}
	i := y*sw + x
	if isTilly(sid[i]) && id == tillyID+7 {
		return // the rod stays behind the head and the tip
	}
	sid[i], scol[i], depth[i] = id, col, 0.002
}

// tillySample colours one sample in her box: her own colour, an ink outline
// on the samples just outside her and where a nearer part covers a farther
// one, a soft shadow on the floor under her, or the scene behind.
func tillySample(i, x, y int, sky0, sky1, outline uint32) uint32 {
	id := sid[i]
	if isTilly(id) {
		if id == tillyID && corner(i, x, y) {
			return inkCol // round the outer corners
		}
		for _, j := range [4]int{i - 1, i + 1, i - sw, i + sw} {
			if j < 0 || j >= len(sid) || !isTilly(sid[j]) || sid[j] == id {
				continue
			}
			if id != faceID && sid[j] != faceID && depth[j] < depth[i]-0.0015 {
				return inkCol
			}
		}
		return scol[i]
	}
	// a dark halo one cell wide keeps her apart from the city behind her
	for _, j := range [6]int{i - 1, i + 1, i - sw, i + sw, i - 2*sw, i + 2*sw} {
		if j >= 0 && j < len(sid) && isTilly(sid[j]) {
			return inkCol
		}
	}
	c := sampleColour(i, x, y, sky0, sky1, outline)
	if sid[i] != 0 {
		// dim the blocks behind her, fading out past her box
		dc := float32(max(tBox[0]-x, x-tBox[2], 0)) / 5
		dr := float32(max(tBox[1]-y/2, y/2-tBox[3], 0)) / 3
		if k := 1 - max(dc, dr); k > 0 {
			c = mix(c, pal[pCrust], 0.8*k)
		}
	}
	dx := (float32(x) + 0.5 - tAnchor[0]) / (tAnchor[2] * 1.15)
	dy := (float32(y) + 0.5 - tAnchor[1]) / (tAnchor[2] * 0.22)
	if d := dx*dx + dy*dy; d < 1 {
		c = mix(c, pal[pCrust], 0.55*(1-d))
	}
	return c
}

// corner reports a sample on a convex corner of a solid part: two touching
// sides are empty and the two opposite sides are filled.
func corner(i, x, y int) bool {
	in := func(j int) bool { return j >= 0 && j < len(sid) && isTilly(sid[j]) }
	l, r, u, d := x > 0 && in(i-1), x < sw-1 && in(i+1), in(i-sw), in(i+sw)
	return (!l && !u && r && d) || (!r && !u && l && d) || (!l && !d && r && u) || (!r && !d && l && u)
}
