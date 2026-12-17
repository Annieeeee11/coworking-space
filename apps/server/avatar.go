package main

import (
	"bytes"
	"hash/fnv"
	"image"
	"image/color"
	"image/png"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
)

var validID = regexp.MustCompile(`^[A-Za-z0-9_.-]{1,128}$`)

// AvatarHandler serves /avatars/<id>: a file from Dir if one exists,
// otherwise a critter face drawn deterministically from the id.
type AvatarHandler struct {
	Dir   string
	mu    sync.Mutex
	cache map[string][]byte
}

func (a *AvatarHandler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	id := strings.TrimPrefix(r.URL.Path, "/avatars/")
	if !validID.MatchString(id) || strings.Contains(id, "..") {
		http.NotFound(w, r)
		return
	}
	if a.Dir != "" {
		for _, ext := range []string{".png", ".jpg", ".jpeg", ".webp"} {
			p := filepath.Join(a.Dir, id, "avatar"+ext)
			if _, err := os.Stat(p); err == nil {
				http.ServeFile(w, r, p)
				return
			}
		}
	}
	a.mu.Lock()
	if a.cache == nil {
		a.cache = map[string][]byte{}
	}
	b, ok := a.cache[id]
	if !ok {
		b = CritterPNG(id)
		if len(a.cache) < maxCachedAvatars { // any id draws a face: don't keep them all
			a.cache[id] = b
		}
	}
	a.mu.Unlock()
	w.Header().Set("Content-Type", "image/png")
	w.Header().Set("Cache-Control", "public, max-age=86400")
	w.Write(b)
}

var critterBG = []color.RGBA{{0xf6, 0xd6, 0xa8, 255}, {0xbf, 0xe3, 0xc0, 255}, {0xc8, 0xd4, 0xf5, 255}, {0xf5, 0xc6, 0xd6, 255}, {0xe6, 0xd9, 0xf7, 255}, {0xd2, 0xee, 0xee, 255}}
var critterFur = []color.RGBA{{0xe0, 0x8a, 0x4a, 255}, {0x8c, 0x6a, 0x4f, 255}, {0xf2, 0xf0, 0xea, 255}, {0x6b, 0x6f, 0x7a, 255}, {0xe8, 0xc3, 0x6b, 255}, {0x3e, 0x37, 0x40, 255}, {0xc9, 0x7c, 0x9a, 255}}

// CritterPNG draws a 16x16 critter face scaled to 64x64. Same id, same bytes.
func CritterPNG(id string) []byte {
	h := fnv.New64a()
	h.Write([]byte(id))
	v := h.Sum64()
	pick := func(n int) int { r := int(v % uint64(n)); v /= uint64(n); return r }
	bg := critterBG[pick(len(critterBG))]
	fur := critterFur[pick(len(critterFur))]
	ears := pick(3) // 0 cat, 1 bear, 2 bunny
	eyes := pick(3) // 0 dots, 1 tall, 2 happy
	blush := pick(2) == 0
	ink := color.RGBA{0x2a, 0x22, 0x33, 255}
	light := color.RGBA{uint8(min(255, int(fur.R)+40)), uint8(min(255, int(fur.G)+40)), uint8(min(255, int(fur.B)+40)), 255}

	const n = 16
	px := make([]color.RGBA, n*n)
	set := func(x, y int, c color.RGBA) {
		if x >= 0 && y >= 0 && x < n && y < n {
			px[y*n+x] = c
		}
	}
	rect := func(x, y, w, hh int, c color.RGBA) {
		for j := y; j < y+hh; j++ {
			for i := x; i < x+w; i++ {
				set(i, j, c)
			}
		}
	}
	rect(0, 0, n, n, bg)
	switch ears {
	case 0:
		rect(3, 2, 2, 3, fur)
		rect(11, 2, 2, 3, fur)
		set(3, 1, fur)
		set(12, 1, fur)
	case 1:
		rect(2, 2, 3, 3, fur)
		rect(11, 2, 3, 3, fur)
		set(3, 3, light)
		set(12, 3, light)
	case 2:
		rect(4, 0, 2, 5, fur)
		rect(10, 0, 2, 5, fur)
	}
	rect(3, 4, 10, 9, fur)
	rect(2, 6, 12, 6, fur)
	rect(5, 9, 6, 4, light)
	switch eyes {
	case 0:
		set(5, 7, ink)
		set(10, 7, ink)
	case 1:
		rect(5, 6, 1, 2, ink)
		rect(10, 6, 1, 2, ink)
	case 2:
		set(4, 7, ink)
		set(5, 6, ink)
		set(6, 7, ink)
		set(9, 7, ink)
		set(10, 6, ink)
		set(11, 7, ink)
	}
	set(7, 9, ink)
	set(8, 9, ink)
	set(7, 10, ink)
	if blush {
		set(4, 9, color.RGBA{0xf2, 0x8b, 0x8b, 255})
		set(11, 9, color.RGBA{0xf2, 0x8b, 0x8b, 255})
	}

	const scale = 4
	img := image.NewRGBA(image.Rect(0, 0, n*scale, n*scale))
	for y := 0; y < n*scale; y++ {
		for x := 0; x < n*scale; x++ {
			img.SetRGBA(x, y, px[(y/scale)*n+x/scale])
		}
	}
	var buf bytes.Buffer
	png.Encode(&buf, img)
	return buf.Bytes()
}

const maxCachedAvatars = 1000
