package main

import "math"

var (
	eye, fwd, right, up vec3
	tanY, tanX          float32
	ortho               bool
	orthoH              float32
)

const near = 0.1

func setupCamera() {
	target := v3(cam[cTargetX], cam[cTargetY], cam[cTargetZ])
	yaw, pitch, dist := cam[cYaw], cam[cPitch], cam[cDist]
	cp, sp := cos(pitch), sin(pitch)
	dir := v3(cp*sin(yaw), -sp, -cp*cos(yaw)) // from the eye to the target
	eye = target.sub(dir.mul(dist))
	fwd = dir.norm()
	right = fwd.cross(v3(0, 1, 0)).norm()
	up = right.cross(fwd)
	fov := cam[cFov]
	if fov <= 0 {
		fov = 0.9
	}
	tanY = float32(math.Tan(float64(fov) / 2))
	asp := cam[cCellAsp]
	if asp <= 0 {
		asp = 2
	}
	// samples are square: a cell is one sample wide and two high
	tanX = tanY * float32(sw) / (float32(sh) / 2 * asp)
	ortho = cam[cOrtho] > 0.5
	orthoH = dist * tanY
}

// project maps a world point to sample space (sx, sy) and view depth. The
// depth is negative for points behind the camera.
func project(p vec3) (float32, float32, float32) {
	d := p.sub(eye)
	z := d.dot(fwd)
	x := d.dot(right)
	y := d.dot(up)
	var nx, ny float32
	if ortho {
		nx = x / (orthoH * tanX / tanY)
		ny = y / orthoH
	} else {
		if z < near {
			return 0, 0, -1
		}
		nx = x / (z * tanX)
		ny = y / (z * tanY)
	}
	nx += cam[cShiftX]
	ny += cam[cShiftY]
	return (nx*0.5 + 0.5) * float32(sw), (0.5 - ny*0.5) * float32(sh), z
}

// cellOf maps a sample position to its cell and sample index.
func cellOf(sx, sy float32) (c, r, si int, ok bool) {
	if sx < 0 || sy < 0 {
		return 0, 0, 0, false
	}
	c, y := int(sx), int(sy)
	if c >= sw || y >= sh {
		return 0, 0, 0, false
	}
	return c, y / 2, y*sw + c, true
}

// visible reports whether a projected point is in front of the scene drawn
// so far at its sample.
func visible(sx, sy, z float32) (c, r int, ok bool) {
	if z <= 0 {
		return 0, 0, false
	}
	c, r, si, ok := cellOf(sx, sy)
	if !ok || depth[si] < z {
		return 0, 0, false
	}
	return c, r, true
}

// tri rasterizes one triangle in sample space with a flat colour.
// paintOver lets a triangle cover samples of its own id whatever the depth,
// so flat layers such as Tilly's face paint in the order they are drawn.
var paintOver bool

func tri(ax, ay, az, bx, by, bz, cx, cy, cz float32, col uint32, id int32, face uint8) {
	area := (bx-ax)*(cy-ay) - (by-ay)*(cx-ax)
	if area >= 0 {
		return // back face
	}
	minx := clampi(int(math.Floor(float64(min(ax, bx, cx)))), 0, sw-1)
	maxx := clampi(int(math.Ceil(float64(max(ax, bx, cx)))), 0, sw-1)
	miny := clampi(int(math.Floor(float64(min(ay, by, cy)))), 0, sh-1)
	maxy := clampi(int(math.Ceil(float64(max(ay, by, cy)))), 0, sh-1)
	if max(ax, bx, cx) < 0 || min(ax, bx, cx) > float32(sw) || max(ay, by, cy) < 0 || min(ay, by, cy) > float32(sh) {
		return
	}
	inv := 1 / area
	ka, kb, kc := az, bz, cz
	if !ortho {
		ka, kb, kc = 1/az, 1/bz, 1/cz
	}
	for y := miny; y <= maxy; y++ {
		py := float32(y) + 0.5
		row := y * sw
		for x := minx; x <= maxx; x++ {
			px := float32(x) + 0.5
			w0 := ((bx-px)*(cy-py) - (by-py)*(cx-px)) * inv
			w1 := ((cx-px)*(ay-py) - (cy-py)*(ax-px)) * inv
			w2 := 1 - w0 - w1
			if w0 < 0 || w1 < 0 || w2 < 0 {
				continue
			}
			k := w0*ka + w1*kb + w2*kc
			d := k
			if !ortho {
				d = 1 / k
			}
			i := row + x
			if d < depth[i] || (paintOver && sid[i] == id) {
				depth[i] = d
				scol[i] = col
				sid[i] = id
				sface[i] = face
			}
		}
	}
}

var lightDir = vec3{0.45, 0.8, 0.35}.norm()

// Face kinds, used to pick a shade glyph per face direction.
const (
	faceTop  = 1
	faceSide = 2 // facing x
	faceEnd  = 3 // facing z
)

var boxFaces = [6][5]int{
	{0, 2, 6, 4, 0}, // -x
	{1, 5, 7, 3, 1}, // +x
	{0, 4, 5, 1, 2}, // -y
	{2, 3, 7, 6, 3}, // +y
	{0, 1, 3, 2, 4}, // -z
	{4, 6, 7, 5, 5}, // +z
}

var boxNormals = [6]vec3{{-1, 0, 0}, {1, 0, 0}, {0, -1, 0}, {0, 1, 0}, {0, 0, -1}, {0, 0, 1}}

// box draws an axis-aligned box from p0 (min) to p1 (max).
func box(p0, p1 vec3, col uint32, id int32) {
	var px, py, pz [8]float32
	for i := 0; i < 8; i++ {
		p := p0
		if i&1 != 0 {
			p.x = p1.x
		}
		if i&2 != 0 {
			p.y = p1.y
		}
		if i&4 != 0 {
			p.z = p1.z
		}
		x, y, z := project(p)
		if z < 0 && !ortho {
			return // crosses the near plane
		}
		px[i], py[i], pz[i] = x, y, z
	}
	for _, f := range boxFaces {
		n := boxNormals[f[4]]
		k := 0.6 + 0.4*clamp(n.dot(lightDir), 0, 1)
		var fk uint8 = faceSide
		switch f[4] {
		case 3:
			k, fk = 1.0, faceTop
		case 4, 5:
			fk = faceEnd
		}
		c := shade(col, k)
		a, b, cc, d := f[0], f[1], f[2], f[3]
		tri(px[a], py[a], pz[a], px[b], py[b], pz[b], px[cc], py[cc], pz[cc], c, id, fk)
		tri(px[a], py[a], pz[a], px[cc], py[cc], pz[cc], px[d], py[d], pz[d], c, id, fk)
	}
}
