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
	thicken()
	// flatten the shell bottom so only the feet hang below it
	for k := 0; k < nv; k++ {
		if tPart[k] == 0 && tPos[k*3+1] < 0.36 {
			tPos[k*3+1] = 0.36
		}
	}
	return int32(nt)
}

// thicken makes the antennas read at cell size: the rods get fatter and the
// tips grow a little around their centres.
func thicken() {
	var ctr [2]vec3
	var cnt [2]float32
	for k := 0; k < tvN; k++ {
		if m := tMat[k]; m == 2 || m == 3 {
			ctr[m-2] = ctr[m-2].add(v3(tPos[k*3], tPos[k*3+1], tPos[k*3+2]))
			cnt[m-2]++
		}
	}
	for i := range ctr {
		if cnt[i] > 0 {
			ctr[i] = ctr[i].mul(1 / cnt[i])
		}
	}
	for k := 0; k < tvN; k++ {
		p := v3(tPos[k*3], tPos[k*3+1], tPos[k*3+2])
		side := 0
		if p.x > 0 {
			side = 1
		}
		switch tMat[k] {
		case 2, 3:
			c := ctr[tMat[k]-2]
			p = c.add(p.sub(c).mul(1.35))
		case 1:
			// push the rod surface away from the line from its base to the tip
			a, b := tPivot[1+side], ctr[side]
			d := b.sub(a)
			s := clamp(p.sub(a).dot(d)/d.dot(d), 0, 1)
			o := a.add(d.mul(s))
			p = o.add(p.sub(o).mul(2.6))
		default:
			continue
		}
		tPos[k*3], tPos[k*3+1], tPos[k*3+2] = p.x, p.y, p.z
	}
}

// rotX and rotZ turn p about the pivot c.
func rotX(p, c vec3, a float32) vec3 {
	s, k := sin(a), cos(a)
	d := p.sub(c)
	return v3(d.x, d.y*k-d.z*s, d.y*s+d.z*k).add(c)
}

func rotZ(p, c vec3, a float32) vec3 {
	s, k := sin(a), cos(a)
	d := p.sub(c)
	return v3(d.x*k-d.y*s, d.x*s+d.y*k, d.z).add(c)
}

// tillyPose places one model-space point for this frame: the part's own
// motion, then the body bob, then yaw, scale and the spot on the floor.
type pose struct {
	walk, phase, idle, yaw, scale, kx float32
	at                                vec3
}

func (q *pose) part(p vec3, part uint8) vec3 {
	w, ph := q.walk, q.phase
	switch part {
	case 1, 2:
		k := float32(1)
		if part == 2 {
			k = -1
		}
		p = rotZ(p, tPivot[part], k*(0.12*sin(q.idle*3+float32(part))+0.18*w*sin(ph*2)))
	case 3, 4:
		k := float32(1)
		if part == 4 {
			k = -1
		}
		p = rotX(p, tPivot[part], k*(-0.7*w*sin(ph))+0.1*sin(q.idle*2))
	case 5, 6:
		k := float32(1)
		if part == 6 {
			k = -1
		}
		s := sin(ph) * k
		p = p.add(v3(0, max(0, s)*0.16*w, s*0.24*w))
	}
	if part <= 4 {
		bob := 0.035*sin(q.idle*2.2)*(1-w) + abs(sin(ph))*0.09*w
		p.y += bob
	}
	return q.place(p)
}

func (q *pose) place(p vec3) vec3 {
	// yaw about the body axis, then a slight look down so the top rim shows
	s, k := sin(q.yaw), cos(q.yaw)
	x, z := p.x*k+p.z*s, -p.x*s+p.z*k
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
	ax, ay, az := project(v3(weekX(w), 0, nearZ+1.4))
	if az <= 0 && !ortho {
		return
	}
	walk := float32(0)
	if cam[cTillyWalk] > 0.5 {
		walk = 1
	}
	hc := clamp(cam[cTillyRows], 8, 40)
	sc := hc * 2 / 2.5 // the model is 2.5 units tall
	// keep her whole body on the screen
	hw := 1.3 * sc * clamp(cam[cTillyAsp], 0.5, 1.5)
	ax = clamp(ax, hw+1, float32(sw)-hw-1)
	ay = clamp(ay, 2.6*sc+2, float32(sh)-2)
	q := pose{walk: walk, phase: t * 9, idle: t, yaw: cam[cTillyYaw], scale: sc,
		kx: clamp(cam[cTillyAsp], 0.5, 1.5), at: v3(ax, ay, 0)}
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
	paintOver = true
	tillyFace(&q, t)
	paintOver = false
	tBox = [4]int{c0 - 1, r0 - 1, c1 + 1, r1 + 1}
	tDrawn = true
	tillyFrameZ = az
}

// tillyFace draws the sticker face on the screen: two panes with the eyes,
// a lower pane with the blush and the prompt. Sizes are in sticker pixels:
// the screen spans x 108..292 and y 145..285 of the 400 px sticker.
func tillyFace(q *pose, t float32) {
	mood := clampi(int(cam[cTillyMood]), 0, 3)
	one := 1.05 / q.scale // one sample, in body units
	rect := func(x0, y0, x1, y1, layer float32, col uint32) {
		mx := func(px float32) float32 { return (px - 200) / 184 * 1.5 }
		my := func(py float32) float32 { return 1.613 - (py-145)/140*1.149 }
		quadXY(q, mx(x0), my(y1), mx(x1), my(y0), 0.75+layer*0.01, col)
	}
	frame := func(x0, y0, x1, y1 float32, line, fill uint32) {
		rect(x0, y0, x1, y1, 0, line)
		d := one / 1.5 * 184 / q.kx // one sample in sticker px, across
		dy := one / 1.149 * 140
		rect(x0+d, y0+dy, x1-d, y1-dy, 1, fill)
	}
	// the gloss line on the top rim
	quadXY(q, -0.62, 1.69, 0.12, 1.69+one, 0.7, 0xf4ebff)
	frame(116, 153, 198, 225, pal[pSky], 0x1e1e2e)
	frame(204, 153, 284, 225, 0x585b70, 0x313244)
	frame(116, 231, 284, 279, 0x45475a, 0x262637)
	ey0, ey1 := float32(166), float32(212)
	switch mood {
	case 2: // sleepy: thin lines
		ey0, ey1 = 186, 194
	case 3: // surprised: taller eyes
		ey0, ey1 = 160, 218
	}
	blink := false
	if b := t - float32(int(t/4.3))*4.3; b < 0.13 && mood != 2 {
		ey0, ey1, blink = 186, 194, true
	}
	sx := one / 1.5 * 184 / q.kx
	sy := one / 1.149 * 140
	for _, x0 := range [2]float32{144, 229} {
		x1 := x0 + 26
		if mood == 2 || blink {
			rect(x0, ey0, x1, ey1, 2, pal[pSky])
			continue
		}
		// round the corners: a tall core and a wider middle
		rect(x0+sx, ey0, x1-sx, ey1, 2, pal[pSky])
		rect(x0, ey0+sy, x1, ey1-sy, 2, pal[pSky])
	}
	rect(128, 250, 152, 259, 2, pal[pPink])
	rect(248, 250, 272, 259, 2, pal[pPink])
	// the prompt: a ">" drawn sample by sample, and a "_"
	for i, d := range [5]float32{0, 1, 2, 1, 0} {
		x := 180 + d*sx
		y := 255 + (float32(i)-2.5)*sy
		rect(x, y, x+sx, y+sy, 2, pal[pGreen])
	}
	rect(180+3*sx, 255+1.5*sy, 180+6*sx, 255+2.5*sy, 2, pal[pGreen])
}

// quadXY draws a flat rectangle facing +z in body space.
func quadXY(q *pose, x0, y0, x1, y1, z float32, col uint32) {
	var sx, sy, sz [4]float32
	for i, p := range [4]vec3{{x0, y0, z}, {x1, y0, z}, {x1, y1, z}, {x0, y1, z}} {
		sx[i], sy[i], sz[i] = q.screen(q.part(p, 0))
	}
	tri(sx[0], sy[0], sz[0], sx[2], sy[2], sz[2], sx[1], sy[1], sz[1], col, faceID, faceEnd)
	tri(sx[0], sy[0], sz[0], sx[3], sy[3], sz[3], sx[2], sy[2], sz[2], col, faceID, faceEnd)
	tri(sx[0], sy[0], sz[0], sx[1], sy[1], sz[1], sx[2], sy[2], sz[2], col, faceID, faceEnd)
	tri(sx[0], sy[0], sz[0], sx[2], sy[2], sz[2], sx[3], sy[3], sz[3], col, faceID, faceEnd)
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
