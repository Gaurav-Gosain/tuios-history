package main

// Tilly walks along the near edge of the city, below the current week, and
// says one line per chapter. The sprite is pixel art: one character is one
// sample, and two samples stack into one cell as a half block.

var tillyRows = [...]string{
	"..Y......S..",
	"...A....A...",
	"...A....A...",
	".OOOOOOOOOO.",
	"OMMMMMMMMMMO",
	"OMKKKKKKKKMO",
	"OMKEEKKEEKMO",
	"OMKEEKKEEKMO",
	"OMKKKKKKKKMO",
	"OMKKKGGGKKMO",
	"OMMMMMMMMMMO",
	".OOOOOOOOOO.",
	"..LL....LL..",
	"..LL....LL..",
}

// eye rows (6 and 7) per mood: plain, happy, sleepy, surprised
var tillyEyes = [4][2]string{
	{"OMKEEKKEEKMO", "OMKEEKKEEKMO"},
	{"OMKEEKKEEKMO", "OMPKKKKKKPMO"},
	{"OMKKKKKKKKMO", "OMKEEKKEEKMO"},
	{"OMEEEKKEEEMO", "OMEEEKKEEEMO"},
}

var tillyLegs = [2][2]string{
	{"..LL....LL..", "..LL....LL.."},
	{"...LL..LL...", "..L......L.."},
}

func tillyColour(ch byte) (uint32, bool) {
	switch ch {
	case 'O':
		return pal[pCrust], true
	case 'M':
		return pal[pMauve], true
	case 'K':
		return pal[pBase], true
	case 'E':
		return pal[pSky], true
	case 'G':
		return pal[pGreen], true
	case 'Y':
		return pal[pYellow], true
	case 'S':
		return pal[pSky], true
	case 'A':
		return pal[pOverlay0], true
	case 'P':
		return pal[pPink], true
	case 'L':
		return shade(pal[pMauve], 0.6), true
	}
	return 0, false
}

func tilly(t float32) {
	w := cam[cTillyX]
	if w < 0 {
		return
	}
	sx, sy, z := project(v3(weekX(w), 0, nearZ+0.9))
	if z <= 0 {
		return
	}
	if tDrawn {
		// the 3D model is drawn already: keep labels off it, add the bubble
		claim(tBox[0], tBox[1], tBox[2], tBox[3], -1, true)
		tillyPrompt()
		tillyBubble(z, (tBox[0]+tBox[2])/2, tBox[1]*2)
		return
	}
	mood := clampi(int(cam[cTillyMood]), 0, 3)
	walk := cam[cTillyWalk] > 0.5
	frame := 0
	bob := 0
	if walk && int(t*8)%2 == 1 {
		frame, bob = 1, 1
	} else if !walk && int(t*1.5)%4 == 0 {
		bob = 1 // a small idle hop
	}
	flip := cam[cTillyFace] < 0
	h := len(tillyRows)
	wd := len(tillyRows[0])
	// anchor: bottom centre of the sprite on the floor point
	x0 := int(sx) - wd/2
	y0 := int(sy) - h - bob
	if y0&1 == 1 {
		y0-- // start on a cell boundary so every cell holds two sprite rows
	}
	row := func(i int) string {
		switch {
		case i == 6 || i == 7:
			return tillyEyes[mood][i-6]
		case i >= 12:
			return tillyLegs[frame][i-12]
		}
		return tillyRows[i]
	}
	for i := 0; i < h; i += 2 {
		ra, rb := row(i), row(i+1)
		r := (y0 + i) / 2
		if r < 0 || r >= rows {
			continue
		}
		for j := 0; j < wd; j++ {
			jj := j
			if flip {
				jj = wd - 1 - j
			}
			c := x0 + j
			if c < 0 || c >= cols {
				continue
			}
			ca, oka := tillyColour(ra[jj])
			cb, okb := tillyColour(rb[jj])
			if !oka && !okb {
				continue
			}
			back := bgAt(c, r)
			if !oka {
				ca = back
			}
			if !okb {
				cb = back
			}
			put(c, r, gUpper, ca, cb, 400000)
		}
	}
	claim(x0, y0/2, x0+wd, (y0+h)/2, -1, true)
	tillyBubble(z, x0+wd/2, y0)
}

// tillyBubble queues the speech bubble above her head; bc is the centre
// column and y0 the top sample row.
func tillyBubble(z float32, bc, y0 int) {
	off, ln := int(cam[cBubbleOff]), int(cam[cBubbleLen])
	if ln > 0 {
		queue = append(queue, queued{label: strs[off : off+ln], c: bc + ln/2 - 2, r: y0/2 - 3, z: z, id: 400001, force: true,
			ac: bc, ar: y0 / 2, az: z, border: pal[pYellow]})
	}
}
