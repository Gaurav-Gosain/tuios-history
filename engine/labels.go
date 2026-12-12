package main

// Labels are screen rectangles. Each one claims its space; a label that would
// overlap a claimed one is folded into it as a "+N" count. DOM panels claim
// their space first, so no label hides behind a panel.

type rect struct {
	c0, r0, c1, r1 int
	owner          int // index in queue, -1 for panels and ground labels
}

var taken []rect

func startLabels() {
	taken = taken[:0]
	queue = queue[:0]
	n := min(int(cam[cOccN]), 4)
	for i := 0; i < n; i++ {
		o := cam[cOcc+i*4:]
		taken = append(taken, rect{int(o[0]), int(o[1]), int(o[2]), int(o[3]), -1})
	}
}

// claim reserves a rectangle. It returns the owner of the first rectangle it
// overlaps (or -2 for no owner) and false when the space is taken.
func claim(c0, r0, c1, r1, owner int, force bool) (int, bool) {
	if !force {
		for _, t := range taken {
			if c0 <= t.c1 && c1 >= t.c0 && r0 <= t.r1 && r1 >= t.r0 {
				return t.owner, false
			}
		}
	}
	taken = append(taken, rect{c0, r0, c1, r1, owner})
	return 0, true
}

type queued struct {
	label      []byte
	c, r       int // anchor of the pane centre, in cells
	z          float32
	id         int32
	hot, force bool
	ac, ar     int // where the tether ends
	az         float32
	border     uint32
	prio       int
	extra      int
	c0, r0, w  int
	placed     bool
}

var queue []queued

// folded[i] holds the id of the pane that absorbed pane i this frame, so JS
// can list what a "+N more" stands for.
var folded [maxRel]int32

func setFolded(id, into int32) {
	i := int(id % 100000)
	if (id >= 100000 && id < 300000 || id >= 500000 && id < 600000) && i < maxRel {
		folded[i] = into
	}
}

func releasePanes(reveal float32, hover int32) {
	sel := int32(cam[cSelected])
	k := 0
	for i := 0; i < nRel; i++ {
		w := rel[i*4]
		kind := int(rel[i*4+3])
		slot := k
		if kind == 2 {
			k++
		}
		if w >= reveal {
			continue
		}
		if (kind == 1 && cam[cDensity] < 1.5) || (kind == 3 && cam[cMoments] < 0.5) {
			continue
		}
		off, ln := int(rel[i*4+1]), int(rel[i*4+2])
		id := int32(100000 + i)
		var top, anchor vec3
		border := pal[pMauve]
		prio := 1
		switch kind {
		case 1:
			border, prio = pal[pOverlay0], 4
			fallthrough
		case 0:
			h := weekTop(int(w))
			top = v3(weekX(w), h+1.3, -nearZ)
			anchor = v3(weekX(w), h, -nearZ+cellW)
		case 2:
			id = int32(200000 + i)
			x, z := islandPos(w, slot)
			top = v3(x, 2.9, z)
			anchor = v3(x, 1.9, z)
			border, prio = pal[eraCols[(slot+3)%len(eraCols)]], 2
		case 3:
			h := weekTop(int(w))
			top = v3(weekX(w), h+2.6, nearZ)
			anchor = v3(weekX(w), h, nearZ-cellW)
			border, prio = pal[pYellow], 3
		}
		sx, sy, z := project(top)
		if z <= 0 {
			continue
		}
		ax, ay, az := project(anchor)
		hot := hover == id || sel == id
		queue = append(queue, queued{label: strs[off : off+ln], c: int(sx), r: int(sy / 2), z: z, id: id, hot: hot,
			ac: int(ax), ar: int(ay / 2), az: az, border: border, prio: prio})
	}
}

func before(a, b *queued) bool {
	if a.force != b.force {
		return a.force
	}
	if a.hot != b.hot {
		return a.hot
	}
	if a.prio != b.prio {
		return a.prio < b.prio
	}
	return a.z < b.z
}

func flushPanes() {
	for i := range folded {
		folded[i] = 0
	}
	for i := 1; i < len(queue); i++ {
		for j := i; j > 0 && before(&queue[j], &queue[j-1]); j-- {
			queue[j], queue[j-1] = queue[j-1], queue[j]
		}
	}
	for i := range queue {
		q := &queue[i]
		q.w = len(q.label) + 2
		q.c0 = q.c - q.w/2 - 1
		q.r0 = q.r - 1
		if q.c0+q.w+1 < -4 || q.c0 > cols+4 || q.r0+2 < 0 || q.r0 >= rows {
			continue
		}
		// keep a pane that is partly off screen fully on screen
		// leave room on the right for a "+N more" suffix
		q.c0 = clampi(q.c0, 0, cols-q.w-10)
		q.r0 = clampi(q.r0, 0, rows-3)
		// the claim keeps three spare columns on the right for a "+N" count
		owner, ok := claim(q.c0, q.r0, q.c0+q.w+9, q.r0+2, i, q.hot || q.force)
		if !ok {
			if owner >= 0 && !queue[owner].force {
				queue[owner].extra++
				setFolded(q.id, queue[owner].id)
			}
			continue
		}
		q.placed = true
	}
	// tethers first, so no tether crosses a pane drawn later
	for i := range queue {
		if queue[i].placed {
			drawTether(&queue[i])
		}
	}
	for i := range queue {
		if queue[i].placed {
			drawPane(&queue[i])
		}
	}
}

func drawTether(q *queued) {
	border := q.border
	if q.hot {
		border = pal[pYellow]
	}
	if q.ac < 0 || q.ac >= cols {
		return
	}
	for rr := q.r0 + 3; rr < q.ar && rr < rows; rr++ {
		if rr < 0 {
			continue
		}
		if depth[(rr*2)*sw+q.ac] < q.az {
			break
		}
		put(q.ac, rr, gVLine, shade(border, 0.6), noBG, 0)
	}
}

var digits = []byte("0123456789")

func drawPane(q *queued) {
	bg, fg, border := pal[pMantle], pal[pText], q.border
	if q.hot {
		border, bg = pal[pYellow], pal[pSurface0]
	}
	c0, r0, w := q.c0, q.r0, q.w
	put(c0, r0, gTL, border, bg, q.id)
	put(c0+w+1, r0, gTR, border, bg, q.id)
	put(c0, r0+2, gBL, border, bg, q.id)
	put(c0+w+1, r0+2, gBR, border, bg, q.id)
	for i := 1; i <= w; i++ {
		put(c0+i, r0, gHLine, border, bg, q.id)
		put(c0+i, r0+2, gHLine, border, bg, q.id)
		put(c0+i, r0+1, ' ', fg, bg, q.id)
	}
	put(c0, r0+1, gVLine, border, bg, q.id)
	put(c0+w+1, r0+1, gVLine, border, bg, q.id)
	text(c0+2, r0+1, q.label, fg, bg, q.id)
	if q.extra > 0 && c0+w+3 < cols {
		// a crowded spot: say how many labels fold into this one
		s := []byte{'+'}
		if q.extra >= 10 {
			s = append(s, digits[q.extra/10%10])
		}
		s = append(s, digits[q.extra%10])
		s = append(s, " more"...)
		text(c0+w+2, r0+1, s, shade(border, 0.9), noBG, q.id)
	}
}

// groundLabels writes the month names along the near edge of the floor.
func groundLabels() {
	for i := 0; i < nLab; i++ {
		w := lab[i*4]
		off, ln := int(lab[i*4+1]), int(lab[i*4+2])
		// try the near edge first, then step toward the camera until the
		// whole label is clear of blocks
		for _, dz := range [...]float32{1.5, 2.6, 3.8} {
			sx, sy, z := project(v3(weekX(w)-cellW/2, 0, nearZ+dz))
			c, r, ok := visible(sx, sy, z)
			if !ok || z > 150 || !clearRow(c, r, ln) {
				continue
			}
			if _, free := claim(c-1, r, c+ln, r, -1, false); free {
				text(c, r, strs[off:off+ln], pal[pOverlay0], pal[pMantle], 0)
			}
			break
		}
	}
}

// clearRow reports whether a run of cells shows only floor or sky.
func clearRow(c, r, n int) bool {
	if r < 0 || r >= rows || c < 0 || c+n >= cols {
		return false
	}
	for i := c - 1; i <= c+n; i++ {
		if i < 0 {
			continue
		}
		if sid[(r*2)*sw+i] != 0 || sid[(r*2+1)*sw+i] != 0 {
			return false
		}
	}
	return true
}
