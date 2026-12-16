package main

// Door is a gap in one wall of a room, measured along that wall.
type Door struct {
	Side string  `json:"side"` // top, bottom, left, right
	At   float64 `json:"at"`   // offset from the room's left (top/bottom) or top (left/right) edge
	W    float64 `json:"w"`
}

// Room is a walled area on the 480x270 map. Everyone inside shares a room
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
}

var Rooms = []Room{
	{ID: "huddle-a", Name: "Huddle A", X: 12, Y: 126, W: 84, H: 48, Doors: []Door{{Side: "top", At: 30, W: 18}}},
	{ID: "huddle-b", Name: "Huddle B", X: 102, Y: 126, W: 84, H: 48, Doors: []Door{{Side: "top", At: 30, W: 18}}},
	{ID: "repo", Name: "Repo corner", X: 12, Y: 186, W: 174, H: 78, Doors: []Door{{Side: "top", At: 120, W: 18}}},
	{ID: "lounge", Name: "Lounge", X: 198, Y: 168, W: 138, H: 96, Doors: []Door{{Side: "top", At: 84, W: 18}}},
	{ID: "game", Name: "Game room", X: 342, Y: 192, W: 132, H: 72, Doors: []Door{{Side: "top", At: 108, W: 18}}},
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
