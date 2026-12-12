package main

import "math"

// Tilly in 3D: the brand model, decimated by site/tools/tilly-mesh.mjs,
// rasterized into the same sample grid as the city. Seven parts move on
// their own (body, two antennas, two hands, two feet) for the walk and the
// idle bob, and the face is drawn as small quads on the screen.

const (
	cTilly3D  = 51 // 1 draws the 3D model instead of the sprite
	cTillyYaw = 52
	tillyID   = 400000
	faceID    = 400002 // the face quads, kept out of the ASCII shading
	maxTV     = 4096
	maxTT     = 4096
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
	return int32(nt)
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
	walk, phase, idle, yaw, scale float32
	at                            vec3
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
	s, k := sin(q.yaw), cos(q.yaw)
	x, z := p.x*k+p.z*s, -p.x*s+p.z*k
	return v3(x*q.scale+q.at.x, p.y*q.scale+q.at.y, z*q.scale+q.at.z)
}

// tilly3D rasterizes the model. It runs in the geometry pass, before the
// cells are shaded, so the model gets the same outline as the blocks.
func tilly3D(t float32) {
	tDrawn = false
	w := cam[cTillyX]
	if cam[cTilly3D] < 0.5 || ttN == 0 || w < 0 {
		return
	}
	walk := float32(0)
	if cam[cTillyWalk] > 0.5 {
		walk = 1
	}
	q := pose{walk: walk, phase: t * 9, idle: t, yaw: cam[cTillyYaw], scale: 1.05, at: v3(weekX(w), 0, nearZ+1.4)}
	c0, r0, c1, r1 := 1<<30, 1<<30, -1, -1
	for k := 0; k < tvN; k++ {
		p := q.part(v3(tPos[k*3], tPos[k*3+1], tPos[k*3+2]), tPart[k])
		tWX[k] = p
		x, y, z := project(p)
		if z <= 0 && !ortho {
			return
		}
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
		lk := 0.42 + 0.58*clamp(n.dot(lightDir), 0, 1)
		col := shade(tCol[tMat[a]], lk)
		var f uint8 = faceSide
		switch {
		case n.y > 0.6:
			f = faceTop
		case abs(n.z) > abs(n.x):
			f = faceEnd
		}
		tri(tSX[a], tSY[a], tSZ[a], tSX[b], tSY[b], tSZ[b], tSX[c], tSY[c], tSZ[c], col, tillyID, f)
	}
	tillyFace(&q, t)
	tBox = [4]int{c0, r0, c1, r1}
	tDrawn = true
	tillyFrameZ = tSZ[0]
}

// tillyFace draws the eyes, the blush and the mouth on the screen, per mood.
func tillyFace(q *pose, t float32) {
	const z = 0.762
	mood := clampi(int(cam[cTillyMood]), 0, 3)
	eyeY0, eyeY1 := float32(1.12), float32(1.32)
	mouth := [4]float32{-0.15, 0.78, 0.15, 0.85}
	switch mood {
	case 1: // happy: eyes squeezed up
		eyeY0, eyeY1 = 1.22, 1.3
		mouth = [4]float32{-0.2, 0.76, 0.2, 0.86}
	case 2: // sleepy: low lines
		eyeY0, eyeY1 = 1.12, 1.16
	case 3: // surprised: tall eyes, round mouth
		eyeY0, eyeY1 = 1.06, 1.38
		mouth = [4]float32{-0.08, 0.72, 0.08, 0.88}
	}
	if b := t - float32(int(t/4.3))*4.3; b < 0.13 && mood != 2 {
		eyeY0, eyeY1 = 1.2, 1.24 // a blink
	}
	quadXY(q, -0.46, eyeY0, -0.16, eyeY1, z, pal[pSky])
	quadXY(q, 0.16, eyeY0, 0.46, eyeY1, z, pal[pSky])
	quadXY(q, -0.64, 0.88, -0.46, 0.99, z, pal[pPink])
	quadXY(q, 0.46, 0.88, 0.64, 0.99, z, pal[pPink])
	quadXY(q, mouth[0], mouth[1], mouth[2], mouth[3], z, pal[pGreen])
}

// quadXY draws a flat rectangle facing +z in body space.
func quadXY(q *pose, x0, y0, x1, y1, z float32, col uint32) {
	var sx, sy, sz [4]float32
	for i, p := range [4]vec3{{x0, y0, z}, {x1, y0, z}, {x1, y1, z}, {x0, y1, z}} {
		w := q.part(p, 0)
		sx[i], sy[i], sz[i] = project(w)
		if sz[i] <= 0 && !ortho {
			return
		}
	}
	// a slight depth bias keeps the face in front of the screen
	for i := range sz {
		sz[i] *= 0.995
	}
	tri(sx[0], sy[0], sz[0], sx[2], sy[2], sz[2], sx[1], sy[1], sz[1], col, faceID, faceEnd)
	tri(sx[0], sy[0], sz[0], sx[3], sy[3], sz[3], sx[2], sy[2], sz[2], col, faceID, faceEnd)
	tri(sx[0], sy[0], sz[0], sx[1], sy[1], sz[1], sx[2], sy[2], sz[2], col, faceID, faceEnd)
	tri(sx[0], sy[0], sz[0], sx[2], sy[2], sz[2], sx[3], sy[3], sz[3], col, faceID, faceEnd)
}

// faceSample colours one sample of a face cell: the feature colour, or the
// screen around it.
func faceSample(i int) uint32 {
	if sid[i] == faceID {
		return scol[i]
	}
	if sid[i] == tillyID {
		return shade(scol[i], 0.8)
	}
	return pal[pCrust]
}

// asciiRamp shades Tilly's inner cells with glyphs by brightness: the ASCII
// shader look.
var asciiRamp = []byte(".:-=+*#")

func tillyCell(c, r int, col uint32) {
	rr, gg, bb := rgb(col)
	l := clamp(0.3*rr+0.59*gg+0.11*bb, 0, 0.999)
	g := asciiRamp[int(l*float32(len(asciiRamp)))]
	put(c, r, g, shade(col, 1.3), shade(col, 0.62), 0)
}
