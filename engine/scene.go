package main

import "math"

// Glyph indexes shared with site/src/glyphs.js. ASCII keeps its own code.
const (
	gUpper  = 128 // upper half block
	gLower  = 129
	gFull   = 130
	gShade1 = 131 // light shade
	gShade2 = 132
	gShade3 = 133
	gHLine  = 134
	gVLine  = 135
	gTL     = 136 // rounded corners
	gTR     = 137
	gBL     = 138
	gBR     = 139
	gDot    = 140 // middle dot
	gBullet = 141
	gStar4  = 142 // four pointed star
)

// Palette slots, set by JS from Catppuccin Mocha.
const (
	pCrust = iota
	pMantle
	pBase
	pSurface0
	pSurface1
	pOverlay0
	pText
	pSubtext
	pMauve
	pBlue
	pSapphire
	pTeal
	pGreen
	pYellow
	pPeach
	pPink
	pRed
	pLavender
	pSky
)

var eraCols = [...]int{pMauve, pBlue, pTeal, pGreen, pPeach, pPink, pSapphire, pYellow, pLavender, pRed, pSky}

const (
	weekGap = 1.3
	dayGap  = 1.15
	cellW   = 0.8
	nearZ   = 3*dayGap + cellW/2 // the near edge of the city
)

func weekX(w float32) float32 { return w * weekGap }
func dayZ(d int) float32      { return float32(d-3) * dayGap }

func dayHeight(c float32) float32 {
	if c <= 0 {
		return 0.06
	}
	// a gentle power curve: one-commit days still read, the busiest stay in frame
	return 0.25 + 0.9*float32(math.Pow(float64(c), 0.4))
}

func weekTop(w int) float32 {
	h := float32(0)
	if w < 0 || w >= nWeeks {
		return h
	}
	for d := 0; d < 7; d++ {
		h = max(h, dayHeight(days[w*7+d]))
	}
	return h
}

func dayID(w, d int) int32 { return int32(1 + w*8 + d) }

func drawCity(reveal float32, hover int32) {
	sel := int32(cam[cSelected])
	focus := cam[cFocus]
	for w := 0; w < nWeeks; w++ {
		fw := float32(w)
		if fw >= reveal {
			break
		}
		grow := clamp(reveal-fw, 0, 1)
		base := pal[eraCols[int(meta[w*8])%len(eraCols)]]
		if focus > -1.5 {
			// the story dims weeks far behind the current one
			dw := focus - fw
			if dw > 6 {
				base = shade(base, 1-clamp((dw-6)/40, 0, 0.18))
			}
		}
		x := weekX(fw)
		for d := 0; d < 7; d++ {
			id := dayID(w, d)
			col := base
			if hover > 0 && hover < 100000 && (hover-1)/8 == int32(w) {
				col = mix(col, pal[pText], 0.3)
			}
			if sel > 0 && sel < 100000 && (sel-1)/8 == int32(w) {
				col = mix(col, pal[pYellow], 0.5)
			}
			if n := days[w*7+d]; n > 0 && n < 4 {
				// quiet days get a lift so the early months still read
				col = mix(col, pal[pText], 0.18)
			}
			h := dayHeight(days[w*7+d]) * grow
			z := dayZ(d)
			box(v3(x-cellW/2, 0, z-cellW/2), v3(x+cellW/2, h, z+cellW/2), col, id)
		}
	}
}

// shadeCells turns the sample grid into cells: shade glyphs inside faces,
// half blocks on edges, and a one-sample outline around every block.
func shadeCells(t float32) {
	for y := 0; y < sh; y++ {
		for x := 0; x < sw; x++ {
			i := y*sw + x
			sedge[i] = 0
			id := sid[i]
			if id == 0 {
				continue
			}
			d := depth[i] * 1.002
			f := sface[i]
			for _, j := range [4]int{i - 1, i + 1, i - sw, i + sw} {
				if (j == i-1 && x == 0) || (j == i+1 && x == sw-1) || j < 0 || j >= len(sid) {
					continue
				}
				if sid[j] != id && (sid[j] == 0 || depth[j] > d) {
					sedge[i] = 1 // silhouette
					break
				}
				if sid[j] == id && sface[j] != f && (j == i+1 || j == i+sw) {
					sedge[i] = 2 // crease between two faces of one block
				}
			}
		}
	}
	sky0, sky1 := pal[pCrust], pal[pBase]
	outline := pal[pCrust]
	for r := 0; r < rows; r++ {
		for c := 0; c < cols; c++ {
			ia := (r*2)*sw + c
			ib := ia + sw
			ci := r*cols + c
			pick[ci] = sid[ia]
			if sid[ib] != 0 && (sid[ia] == 0 || depth[ib] < depth[ia]) {
				pick[ci] = sid[ib]
			}
			if sid[ia] == faceID || sid[ib] == faceID {
				// the face stays solid colour: eyes, blush and mouth
				put(c, r, gUpper, faceSample(ia), faceSample(ib), 0)
				pick[ci] = tillyID
				continue
			}
			if sid[ia] == tillyID && sid[ib] == tillyID && sedge[ia] != 1 && sedge[ib] != 1 {
				tillyCell(c, r, mix(scol[ia], scol[ib], 0.5))
				pick[ci] = tillyID
				continue
			}
			if sid[ia] != 0 && sid[ia] == sid[ib] && sedge[ia] == 0 && sedge[ib] == 0 && sface[ia] == sface[ib] {
				col := scol[ia]
				switch sface[ia] {
				case faceTop:
					put(c, r, gShade1, shade(col, 1.22), col, 0)
				case faceEnd:
					put(c, r, gShade2, col, shade(col, 0.74), 0)
				default:
					put(c, r, gShade3, shade(col, 0.6), shade(col, 0.88), 0)
				}
				continue
			}
			put(c, r, gUpper, sampleColour(ia, c, r*2, sky0, sky1, outline), sampleColour(ib, c, r*2+1, sky0, sky1, outline), 0)
		}
	}
}

func sampleColour(i, x, y int, sky0, sky1, outline uint32) uint32 {
	switch {
	case sid[i] == 0:
		return background(y, sky0, sky1)
	case sedge[i] == 1 && sid[i] < 600000:
		// feature windows are too small to outline
		return outline
	case sedge[i] == 2:
		return shade(scol[i], 0.55)
	}
	return scol[i]
}

// background colours one empty sample: a sky gradient above the horizon and
// a flat floor below it that fades into the distance.
func background(y int, sky0, sky1 uint32) uint32 {
	ny := 1 - (float32(y)+0.5)/float32(sh)*2 - cam[cShiftY]
	var dirY, oy float32
	if ortho {
		oy = eye.y + up.y*ny*orthoH
		dirY = fwd.y
	} else {
		oy = eye.y
		dirY = fwd.y + up.y*ny*tanY
	}
	if dirY < -1e-4 && oy > 0 {
		k := -oy / dirY
		return mix(pal[pMantle], sky0, clamp(k/140, 0, 1)*0.6)
	}
	h := clamp(dirY*0.9+0.1, 0, 1)
	return mix(sky0, sky1, (1-h)*(1-h)*0.45)
}

func put(c, r int, g byte, fg, bg uint32, id int32) {
	if c < 0 || r < 0 || c >= cols || r >= rows {
		return
	}
	i := r*cols + c
	cellA[i] = fg>>16&0xff | fg&0xff00 | (fg&0xff)<<16 | uint32(g)<<24
	if bg != noBG {
		cellB[i] = bg>>16&0xff | bg&0xff00 | (bg&0xff)<<16
	}
	if id != 0 {
		pick[i] = id
	}
}

// bgAt reads back the background colour of a cell.
func bgAt(c, r int) uint32 {
	b := cellB[r*cols+c]
	return (b&0xff)<<16 | b&0xff00 | (b>>16)&0xff
}

const noBG = 0xffffffff

func text(c, r int, s []byte, fg, bg uint32, id int32) {
	for i, ch := range s {
		put(c+i, r, ch, fg, bg, id)
	}
}

// groundGrid marks the floor with a dot at every week and day crossing.
func groundGrid() {
	col := pal[pSurface1]
	for w := -6; w < nWeeks+6; w++ {
		for d := -4; d <= 10; d++ {
			x := weekX(float32(w)) + weekGap/2
			z := dayZ(d) - dayGap/2
			sx, sy, dz := project(v3(x, 0, z))
			c, r, si, ok := cellOf(sx, sy)
			if !ok || dz <= 0 || (sid[si] != 0 && depth[si] < dz) {
				continue
			}
			g := byte(gDot)
			if d == -1 || d == 8 {
				g = '+'
			}
			put(c, r, g, mix(pal[pBase], col, clamp(1-dz/140, 0.15, 1)), noBG, 0)
		}
	}
}

// islands draws each library split out of tuios as its own small island
// beside the city, with a bridge of dots back to the week it left.
func islands(reveal float32, hover int32) {
	k := 0
	sel := int32(cam[cSelected])
	for i := 0; i < nRel; i++ {
		if int(rel[i*4+3]) != 2 {
			continue
		}
		w := rel[i*4]
		slot := k
		k++
		if w >= reveal {
			continue
		}
		grow := clamp(reveal-w, 0, 1)
		x, z := islandPos(w, slot)
		id := int32(200000 + i)
		col := pal[eraCols[(slot+3)%len(eraCols)]]
		if hover == id || sel == id {
			col = mix(col, pal[pYellow], 0.5)
		}
		box(v3(x-1, 0, z-0.8), v3(x+1, 0.25*grow, z+0.8), shade(pal[pSurface1], 1.1), id)
		box(v3(x-0.4, 0.25, z-0.4), v3(x+0.4, 1.85*grow, z+0.4), col, id)
	}
}

func islandPos(w float32, slot int) (float32, float32) {
	return weekX(w) + float32(slot%6)*2.8 - 2, -7 - float32(slot/6)*3.6 - float32(slot%2)*1.3
}

// bridges joins each island to the city with a dotted line.
func bridges(reveal float32) {
	k := 0
	for i := 0; i < nRel; i++ {
		if int(rel[i*4+3]) != 2 {
			continue
		}
		w := rel[i*4]
		slot := k
		k++
		if w >= reveal {
			continue
		}
		x, z := islandPos(w, slot)
		col := shade(pal[eraCols[(slot+3)%len(eraCols)]], 0.8)
		for s := float32(0); s < 1; s += 0.06 {
			bx := weekX(w) + (x-weekX(w))*s
			bz := -nearZ + (z+0.8+nearZ)*s
			sx, sy, dz := project(v3(bx, 0.05, bz))
			if c, r, ok := visible(sx, sy, dz); ok {
				put(c, r, gDot, col, noBG, 0)
			}
		}
	}
}

// lights marks each person's first week with a small light that floats
// above the city.
func lights(reveal, t float32) {
	for w := 0; w < nWeeks && float32(w) < reveal; w++ {
		n := min(int(meta[w*8+2]), 24)
		top := weekTop(w)
		for j := 0; j < n; j++ {
			h := hash(uint32(w*131 + j*7919 + 17))
			fz := float32(h%1000)/1000*7 - 3.5
			fx := float32(h>>10%1000) / 1000
			bob := sin(t*1.3+float32(h%628)/100) * 0.2
			y := top + 1.2 + float32(h>>20%100)/100*1.8 + bob
			sx, sy, dz := project(v3(weekX(float32(w))+fx-0.5, y, fz))
			if c, r, ok := visible(sx, sy, dz); ok {
				put(c, r, gBullet, pal[eraCols[h%uint32(len(eraCols))]], noBG, int32(300000+w))
			}
		}
	}
}

// rain drops falling stars on the weeks people starred the repo, capped so
// the busiest weeks stay readable.
func rain(reveal, t, amount float32) {
	for w := max(0, int(cam[cRainFrom])); w < nWeeks && float32(w) < reveal; w++ {
		n := min(int(sqrt(meta[w*8+1])*1.5*amount), 24)
		for j := 0; j < n; j++ {
			h := hash(uint32(w*7331 + j*104729 + 3))
			fz := float32(h%1000)/1000*9 - 4.5
			fx := float32(h>>10%1000)/1000 - 0.5
			speed := 2 + float32(h>>20%100)/50
			const top = 16
			ph := float32(h>>4%1000) / 1000 * top
			y := top - float32(math.Mod(float64(t*speed+ph), top))
			sx, sy, dz := project(v3(weekX(float32(w))+fx, y, fz))
			c, r, ok := visible(sx, sy, dz)
			if !ok || dz > 45 {
				continue
			}
			g := byte('*')
			if y < 0.6 {
				g = gStar4
			}
			put(c, r, g, pal[pYellow], noBG, 0)
		}
	}
}

// cursor blinks above the current week, like a terminal cursor at the head
// of the history.
func cursor(t float32) {
	if cam[cFocus] < -1.5 || int(t*2)%2 == 1 {
		return
	}
	w := clampi(int(cam[cFocus]), 0, nWeeks-1)
	sx, sy, dz := project(v3(weekX(float32(w)), weekTop(w)+0.7, 0))
	if c, r, ok := visible(sx, sy, dz); ok {
		put(c, r, gFull, pal[pYellow], noBG, 0)
	}
}
