// Shared by the player card and the side panel. A late classification can
// fill an untouched field, but typing (including clearing it) owns the draft.
class NoteTopicInput {
  constructor(input, origin) {
    this.input = input;
    this.origin = origin;
    this.edited = false;
    input.addEventListener("input", () => this.markEdited());
  }

  markEdited() {
    this.edited = true;
    this.origin.textContent = "";
    this.input.placeholder = "Unfiled";
  }

  reset(note) {
    this.edited = false;
    this.apply(note);
  }

  apply(note) {
    if (this.edited) return;
    this.input.value = note.topic || "";
    this.origin.textContent = note.topicSource === "auto" && note.topic ? "Auto-assigned" : "";
    this.input.placeholder = note.topicSource === "manual" || note.topicSource === "unclassified"
      ? "Unfiled" : "Auto-file or enter a topic";
  }
}
