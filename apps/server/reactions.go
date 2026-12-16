package main

import "slices"

// Emoji reactions on office and room chat. A message's reactions map each
// emoji to the names of the people who reacted, in the order they did.
// Direct messages are never stored, so they can't be reacted to.

// reactionEmoji is the fixed set people can react with.
var reactionEmoji = map[string]bool{"👍": true, "❤️": true, "😂": true, "🎉": true, "👀": true, "🙏": true}

const reactorsMax = 50 // names kept per emoji per message

// toggleReaction adds name's emoji reaction to message id in channel, or
// removes it if it is already there. It returns the updated message, whether
// the reaction is now on, and false if there is no such message.
//
// Reaction maps are never changed in place: a toggle builds a new map, so
// history snapshots handed out earlier stay safe to read without the lock.
func (h *Hub) toggleReaction(channel, id, emoji, name string) (ChatMessage, bool, bool) {
	h.mu.Lock()
	defer h.mu.Unlock()
	msgs := h.chat
	if channel != "office" {
		msgs = h.roomChat[channel]
	}
	i := slices.IndexFunc(msgs, func(m ChatMessage) bool { return m.ID == id })
	if i < 0 {
		return ChatMessage{}, false, false
	}
	old := msgs[i].Reactions
	names := old[emoji]
	on := !slices.Contains(names, name)
	if on && len(names) >= reactorsMax {
		return msgs[i], false, true // full: leave it as it is
	}
	next := make(map[string][]string, len(old)+1)
	for k, v := range old {
		next[k] = v
	}
	if on {
		next[emoji] = append(slices.Clone(names), name)
	} else if rest := slices.DeleteFunc(slices.Clone(names), func(n string) bool { return n == name }); len(rest) > 0 {
		next[emoji] = rest
	} else {
		delete(next, emoji)
	}
	if len(next) == 0 {
		next = nil
	}
	msgs[i].Reactions = next
	if h.store != nil {
		h.store.EnqueueReaction(id, emoji, name, on)
	}
	return msgs[i], on, true
}
