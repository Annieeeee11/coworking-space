package main

// Door is a gap in one wall of a room, measured along that wall.
type Door struct {
	Side string  `json:"side"` // top, bottom, left, right
	At   float64 `json:"at"`   // offset from the room's left (top/bottom) or top (left/right) edge
	W    float64 `json:"w"`
}

// World is the size of the whole map in pixels (the browser upscales it).
// The building fills the top-left BW x BH; the rest is garden and trees.
var World = struct {
	W  float64 `json:"w"`
	H  float64 `json:"h"`
	BW float64 `json:"bw"`
	BH float64 `json:"bh"`
}{W: 960, H: 620, BW: 900, BH: 540}

// Desk is a personal desk on the team floor. People are given one when they
// join and start there. X, Y is the desk's top-left; the seat is below it.
type Desk struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
}

// Seat is where a person stands at the desk.
func (d Desk) Seat() (float64, float64) { return d.X + 12, d.Y + 22 }

// Desks: two rows of two pods, six desks each, on the east wing.
var Desks = func() []Desk {
	var out []Desk
	for _, y := range []float64{46, 86} {
		for _, x0 := range []float64{500, 704} {
			for i := 0; i < 6; i++ {
				out = append(out, Desk{X: x0 + float64(i)*28, Y: y})
			}
		}
	}
	return out
}()

// Room is a walled area on the map. Everyone inside shares a room
// chat. The browser builds the walls from this list, so it is the one source
// of truth for room geometry. Coordinates sit on the 6px walking grid.
type Room struct {
	ID    string  `json:"id"`
	Name  string  `json:"name"`
	X     float64 `json:"x"`
	Y     float64 `json:"y"`
	W     float64 `json:"w"`
	H     float64 `json:"h"`
	Doors []Door  `json:"doors"`
	// Stage, if set, is a spotlight: everyone in the room hears whoever
	// stands on it at full volume. Elsewhere in such a room, voices fade
	// with distance, like in the open office.
	Stage *Rect `json:"stage,omitempty"`
	// Lockable rooms can be locked by the people inside; others knock.
	Lockable bool `json:"lockable,omitempty"`
}

// Rect is an axis-aligned area on the map.
type Rect struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
	W float64 `json:"w"`
	H float64 `json:"h"`
}

// Contains reports whether (x, y) is inside r.
func (r Rect) Contains(x, y float64) bool { return x >= r.X && x < r.X+r.W && y >= r.Y && y < r.Y+r.H }

var Rooms = []Room{
	{ID: "huddle-a", Name: "Huddle A", X: 12, Y: 126, W: 84, H: 48, Doors: []Door{{Side: "top", At: 30, W: 18}}, Lockable: true},
	{ID: "huddle-b", Name: "Huddle B", X: 102, Y: 126, W: 84, H: 48, Doors: []Door{{Side: "top", At: 30, W: 18}}, Lockable: true},
	{ID: "repo", Name: "Repo corner", X: 12, Y: 186, W: 174, H: 78, Doors: []Door{{Side: "top", At: 120, W: 18}}},
	{ID: "lounge", Name: "Lounge", X: 198, Y: 168, W: 138, H: 96, Doors: []Door{{Side: "top", At: 84, W: 18}}, Lockable: true},
	{ID: "game", Name: "Game room", X: 342, Y: 192, W: 132, H: 72, Doors: []Door{{Side: "top", At: 108, W: 18}}, Lockable: true},
	// east wing
	{ID: "media", Name: "Media room", X: 504, Y: 144, W: 192, H: 120, Doors: []Door{{Side: "top", At: 84, W: 24}}, Lockable: true},
	{ID: "booth-1", Name: "Focus booth 1", X: 714, Y: 150, W: 54, H: 60, Doors: []Door{{Side: "bottom", At: 18, W: 18}}, Lockable: true},
	{ID: "booth-2", Name: "Focus booth 2", X: 774, Y: 150, W: 54, H: 60, Doors: []Door{{Side: "bottom", At: 18, W: 18}}, Lockable: true},
	{ID: "booth-3", Name: "Focus booth 3", X: 834, Y: 150, W: 54, H: 60, Doors: []Door{{Side: "bottom", At: 18, W: 18}}, Lockable: true},
	// south wing
	{ID: "townhall", Name: "Town hall", X: 12, Y: 306, W: 270, H: 138, Doors: []Door{{Side: "top", At: 120, W: 30}},
		Stage: &Rect{X: 24, Y: 312, W: 246, H: 40}},
	{ID: "library", Name: "Library", X: 12, Y: 456, W: 270, H: 78, Doors: []Door{{Side: "top", At: 120, W: 30}}},
	{ID: "garden", Name: "Garden", X: 594, Y: 414, W: 294, H: 120, Doors: []Door{{Side: "top", At: 132, W: 30}}},
}

// RoomAt returns the id of the room containing (x, y), or "" for the open office.
func RoomAt(x, y float64) string {
	for _, r := range Rooms {
		if x > r.X && x < r.X+r.W && y > r.Y && y < r.Y+r.H {
			return r.ID
		}
	}
	return ""
}

func roomName(id string) string {
	for _, r := range Rooms {
		if r.ID == id {
			return r.Name
		}
	}
	return ""
}
