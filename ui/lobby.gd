extends CenterContainer

var searching := false


func _ready() -> void:
	%Welcome.text = "Welcome, %s" % Net.username
	%Find.pressed.connect(_on_find)
	%SignOut.pressed.connect(Net.sign_out)
	_load_decks()


func _load_decks() -> void:
	var result := await Net.list_decks()
	if not is_inside_tree():
		return  # Signed out meanwhile.
	if result.problem != "":
		%Status.text = result.problem
		return
	for deck: String in result.decks:
		%Deck.add_item(deck)
		if deck == Net.deck:
			%Deck.select(%Deck.item_count - 1)
	%Deck.disabled = false
	%Find.disabled = false


func _on_find() -> void:
	searching = not searching
	%Find.text = "Cancel" if searching else "Find match"
	%Status.text = "Looking for an opponent…" if searching else ""
	%Deck.disabled = searching
	if searching:
		Net.find_match(%Deck.get_item_text(%Deck.selected))
	else:
		Net.cancel_search()
