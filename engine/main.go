// Package main is the ANSI 3D engine of history.tuios.dev. It rasterizes a
// 3D contribution graph of the tuios repository into a grid of terminal
// cells: a glyph, a foreground and a background colour each. JavaScript
// uploads the grid to WebGL and draws the glyphs from an atlas.
//
// Build: marmot build -target wasip1/wasm -release -O z -s -o ../site/engine.wasm .
package main

import "unsafe"

const (
	maxCols  = 480
	maxRows  = 200
	maxWeeks = 1024
	maxRel   = 512
	maxLab   = 256
)

// cam slots, written by JS before each frame.
const (
	cTargetX   = 0
	cTargetY   = 1
	cTargetZ   = 2
	cYaw       = 3
	cPitch     = 4
	cDist      = 5
	cFov       = 6
	cOrtho     = 7
	cCellAsp   = 8 // cell height / width in pixels
	cTime      = 9
	cFocus     = 10 // story week, -2 in explore
	cRain      = 11 // 0..1
	cQuality   = 12
	cHover     = 13
	cReveal    = 14 // weeks shown
	cSelected  = 15
	cLights    = 16
	cDensity   = 17 // 1 majors, 2 all releases
	cShiftX    = 18 // lens shift in NDC
	cRainFrom  = 19 // first week that rains
	cShiftY    = 20
	cBubbleOff = 21 // Tilly's speech bubble text in strs
	cBubbleLen = 22
	cOccN      = 23 // DOM panels to keep labels out of: count, then 4 floats each
	cOcc       = 24
	cTillyX    = 40 // Tilly's week, below 0 hides her
	cTillyMood = 41
	cTillyWalk = 42
	cTillyFace = 43
	cMoments   = 44 // 1 shows milestone flags
)

// Shared buffers. JS reads and writes them through the pointers from buf().
var (
	cam [64]float32

	// days: commits per day, 7 per week. meta: 8 floats per week:
	// 0 chapter, 1 stars, 2 new people, 3 prs.
	days [maxWeeks * 7]float32
	meta [maxWeeks * 8]float32

	// rel: 4 floats per pane: week, label offset, label length, kind
	// (0 major release, 1 other release, 2 library, 3 milestone).
	rel [maxRel * 4]float32
	// lab: 4 floats per ground label: week, offset, length, unused.
	lab  [maxLab * 4]float32
	strs [32768]byte

	// palette: 0xRRGGBB, set by JS.
	pal [32]uint32

	nWeeks, nRel, nLab int

	cols, rows int
	sw, sh     int
	depth      []float32
	scol       []uint32
	sid        []int32
	sface      []uint8
	sedge      []uint8
	cellA      []uint32 // r | g<<8 | b<<16 | glyph<<24 (fg)
	cellB      []uint32 // r | g<<8 | b<<16 (bg)
	pick       []int32
)

func ptr[T any](p *T) int32 { return int32(uintptr(unsafe.Pointer(p))) }

//go:wasmexport buf
func buf(kind int32) int32 {
	switch kind {
	case 0:
		return ptr(&cam[0])
	case 1:
		return ptr(&days[0])
	case 2:
		return ptr(&meta[0])
	case 3:
		return ptr(&rel[0])
	case 4:
		return ptr(&lab[0])
	case 5:
		return ptr(&strs[0])
	case 6:
		return ptr(&pal[0])
	case 7:
		return ptr(&cellA[0])
	case 8:
		return ptr(&cellB[0])
	case 9:
		return ptr(&pick[0])
	case 10:
		return ptr(&folded[0])
	case 11:
		return ptr(&sysB[0])
	case 12:
		return ptr(&segB[0])
	case 13:
		return ptr(&featB[0])
	case 14:
		return ptr(&meshB[0])
	case 15:
		return ptr(&blabB[0])
	}
	return 0
}

//go:wasmexport setCounts
func setCounts(weeks, rels, labs int32) {
	nWeeks, nRel, nLab = int(weeks), int(rels), int(labs)
}

//go:wasmexport resize
func resize(c, r int32) {
	cols, rows = clampi(int(c), 8, maxCols), clampi(int(r), 4, maxRows)
	sw, sh = cols, rows*2
	n := sw * sh
	if cap(depth) < n {
		depth = make([]float32, n)
		scol = make([]uint32, n)
		sid = make([]int32, n)
		sface = make([]uint8, n)
		sedge = make([]uint8, n)
	}
	depth, scol, sid, sface, sedge = depth[:n], scol[:n], sid[:n], sface[:n], sedge[:n]
	if cellA == nil {
		cellA = make([]uint32, maxCols*maxRows)
		cellB = make([]uint32, maxCols*maxRows)
		pick = make([]int32, maxCols*maxRows)
	}
	m := cols * rows
	cellA, cellB, pick = cellA[:m], cellB[:m], pick[:m]
}

//go:wasmexport frame
func frame(t float32) int32 {
	if cols == 0 {
		return 0
	}
	setupCamera()
	for i := range depth {
		depth[i] = 1e30
		sid[i] = 0
	}
	reveal := cam[cReveal]
	hover := int32(cam[cHover])

	if cam[cBoard] > 0.5 {
		tDrawn = false
		sel := int32(cam[cSelected])
		buildings(hover, sel)
		packet(t)
		litStrips()
		shadeCells(t)
		boardFloor()
		traces(t)
		packetMark(t)
		startLabels()
		boardPanes(hover, sel)
		flushPanes()
		boardLabels()
		return int32(cols * rows)
	}
	drawCity(reveal, hover)
	islands(reveal, hover)
	tilly3D(t)
	shadeCells(t)
	groundGrid()
	bridges(reveal)
	if cam[cLights] > 0 {
		lights(reveal, t)
	}
	if cam[cRain] > 0 {
		rain(reveal, t, cam[cRain])
	}
	cursor(t)

	startLabels()
	tilly(t)
	releasePanes(reveal, hover)
	flushPanes()
	groundLabels()
	return int32(cols * rows)
}

func main() {}
