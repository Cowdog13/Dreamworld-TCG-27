extends Control
## The table. It shows what the game server says and sends the player's moves back.
## The rules are in server/rules/dreamworld.js, not here.

signal left

const CARD := preload("res://ui/card.tscn")
const ROWS := 2
const COLUMNS := 4
const SELECTED := Color.WHITE
const ALLOWED := Color("6fcf7f")
const ATTACKING := Color("ffb347")
## How long each initiative is shown for: the attacks, then the result.
const ATTACK_SEC := 1.3
const RESULT_SEC := 0.7

var view := {}
## Cards picked from the hand: one to place, or any number to replace in the mulligan.
var selected: Array[int] = []
## Messages wait here while combat is being shown.
var queue: Array[Dictionary] = []
var showing := false
var started := false
var leaving := false
## Board spaces as [row][column], by side.
var spaces := {"you": [], "opponent": []}


func _ready() -> void:
	for side: String in spaces:
		var rows: Array = [[], []]
		# The front rows face each other, so the opponent's back row is drawn first.
		for row: int in ([0, 1] if side == "you" else [1, 0]):
			for column in COLUMNS:
				var space: CardView = CARD.instantiate()
				(%YourBoard if side == "you" else %OpponentBoard).add_child(space)
				space.show_card({})
				if side == "you":
					space.pressed.connect(_on_space.bind(row, column))
				rows[row].append(space)
		spaces[side] = rows
	%Main.pressed.connect(_on_button.bind(true))
	%Other.pressed.connect(_on_button.bind(false))
	%Leave.pressed.connect(_on_leave)
	Net.message_received.connect(_on_message)
	Net.send("ready")


func _on_message(kind: String, data: Dictionary) -> void:
	match kind:
		"start":
			started = true
			queue.append(data)
		"state":
			if started:
				queue.append(data)
		"refused", "problem":
			%Status.text = data.text
	if not showing:
		_show_next()


func _show_next() -> void:
	showing = true
	while not queue.is_empty():
		var data: Dictionary = queue.pop_front()
		for event: Dictionary in data.events:
			%Log.add_text(event.text + "\n")
			if event.has("attacks"):
				await _show_attacks(event, int(data.view.seat))
		view = data.view
		selected.clear()
		_refresh()
	showing = false


func _show_attacks(event: Dictionary, seat: int) -> void:
	%Main.hide()
	%Other.hide()
	%Status.text = "Combat: initiative %d" % event.initiative
	var damage := {}
	for attack: Dictionary in event.attacks:
		var mine := int(attack.seat) == seat
		var target_side := "opponent" if mine else "you"
		spaces["you" if mine else "opponent"][attack.row][attack.column].mark(ATTACKING)
		var target: Variant = target_side
		if attack.target_row >= 0:
			target = spaces[target_side][attack.target_row][attack.column]
		damage[target] = damage.get(target, 0) + int(attack.damage)
	for target: Variant in damage:
		if target is CardView:
			target.show_hit(damage[target])
		else:
			_morale(target).text += "  -%d" % damage[target]
	await _pause(ATTACK_SEC)
	for side: String in spaces:
		var index := seat if side == "you" else 1 - seat
		_show_board(side, event.boards[index])
		_morale(side).text = "%d Morale" % event.morale[index]
	await _pause(RESULT_SEC)


## Stops for good if the player leaves meanwhile, because the timer goes with the screen.
func _pause(seconds: float) -> void:
	var timer := Timer.new()
	add_child(timer)
	timer.start(seconds)
	await timer.timeout
	timer.queue_free()


func _morale(side: String) -> Label:
	return %YouMorale if side == "you" else %OpponentMorale


func _refresh() -> void:
	%Turn.text = "" if view.turn == 0 else "Turn %d: %s priority" % [
		view.turn, "you have" if view.first else "opponent has"]
	_show_side(view.you, %YouName, %YouMorale, %YouInfo)
	_show_side(view.opponent, %OpponentName, %OpponentMorale, %OpponentInfo)
	_show_board("you", view.you.board)
	_show_board("opponent", view.opponent.board)
	_show_hand()
	_show_choices()


func _show_side(side: Dictionary, title: Label, morale: Label, info: Label) -> void:
	title.text = side.name
	morale.text = "%d Morale" % side.morale
	var dedication: Array[String] = []
	for faction: String in side.dedication:
		dedication.append("%s %d" % [faction, side.dedication[faction]])
	var top: Dictionary = side.stack[-1]
	info.text = "Energy: %d\nHand: %d    Deck: %d    Discard: %d\nDreamplanes left: %d\nDedication: %s\nOn top: %s" % [
		side.energy, side.hand_count, side.deck_count, side.discard_count,
		side.plane_count, ", ".join(dedication), top.name]
	var lines: Array[String] = ["Energy each turn"]
	for i: int in range(side.stack.size() - 1, -1, -1):
		var on_top: bool = i == side.stack.size() - 1
		var card: Dictionary = side.stack[i]
		lines.append("%s: %d%s" % [card.name, card.mentality if on_top else card.tenacity,
			" now, then %d" % card.tenacity if on_top else ""])
	info.tooltip_text = "\n".join(lines)


func _show_board(side: String, board: Array) -> void:
	for row in ROWS:
		for column in COLUMNS:
			var card: Variant = board[row][column]
			spaces[side][row][column].show_card(card if card else {})


func _show_hand() -> void:
	for old in %Hand.get_children():
		%Hand.remove_child(old)
		old.queue_free()
	for card: Dictionary in view.hand:
		var shown: CardView = CARD.instantiate()
		%Hand.add_child(shown)
		shown.show_card(card)
		shown.pressed.connect(_on_hand.bind(int(card.id)))
		if view.phase == "placement" and card.why_not != "":
			shown.modulate = Color(1, 1, 1, 0.45)
			shown.tooltip_text += "\n\n" + card.why_not


func _show_choices() -> void:
	var main := ""
	var other := ""
	var waiting := "Waiting for %s…" % view.opponent.name
	match view.phase:
		"choose_first":
			waiting = "%s won the roll and is choosing who goes first…" % view.opponent.name
			%Status.text = "You won the roll. Do you want to go first?"
			main = "Go first"
			other = "Go second"
		"mulligan":
			%Status.text = "Click any cards you want to replace. You can only do this once."
			main = "Keep hand" if selected.is_empty() else "Replace %d" % selected.size()
		"dreamplane":
			var plane: Dictionary = view.you.stack[-1]
			waiting = "%s is choosing whether to pass their Dreamplane…" % view.opponent.name
			%Status.text = "%s gives %d energy now, then %d each turn, and %d %s dedication. Passing discards it for the next one." % [
				plane.name, plane.mentality, plane.tenacity, plane.dedication, plane.faction]
			main = "Keep it"
			other = "Pass it"
		"placement":
			waiting = "%s is placing Dreamshapes…" % view.opponent.name
			%Status.text = "Click a card, then a space on your side." if selected.is_empty() else "Now click an empty space."
			main = "End placement"
		"over":
			%Status.text = "You win!" if view.won else "You lose."
			%Leave.text = "Back to lobby"
	if view.phase != "over" and not view.my_move:
		%Status.text = waiting
		main = ""
		other = ""
	%Main.text = main
	%Main.visible = main != ""
	%Other.text = other
	%Other.visible = other != ""


func _on_hand(id: int) -> void:
	if showing or not view.my_move or view.phase not in ["mulligan", "placement"]:
		return
	var card: Dictionary = view.hand.filter(func(held): return int(held.id) == id)[0]
	if view.phase == "placement" and card.why_not != "":
		%Status.text = card.why_not
		return
	if id in selected:
		selected.erase(id)
	else:
		if view.phase == "placement":
			selected.clear()
		selected.append(id)
	for shown: CardView in %Hand.get_children():
		if int(shown.card.id) in selected:
			shown.mark(SELECTED)
		else:
			shown.unmark()
	for space: CardView in spaces.you[0] + spaces.you[1]:
		if space.card.is_empty() and view.phase == "placement" and not selected.is_empty():
			space.mark(ALLOWED)
		else:
			space.unmark()
	_show_choices()


func _on_space(row: int, column: int) -> void:
	if not showing and not view.is_empty() and view.phase == "placement" and not selected.is_empty():
		Net.send("play", {"card": selected[0], "row": row, "column": column})


func _on_button(main: bool) -> void:
	%Main.hide()
	%Other.hide()
	match view.phase:
		"choose_first":
			Net.send("choose_first", {"first": main})
		"mulligan":
			Net.send("mulligan", {"cards": selected})
		"dreamplane":
			Net.send("dreamplane", {"pass": not main})
		"placement":
			Net.send("end_placement")


func _on_leave() -> void:
	if not leaving and not view.is_empty() and view.phase != "over":
		leaving = true
		%Leave.text = "Leave and lose?"
		await _pause(3.0)
		leaving = false
		if view.phase != "over":
			%Leave.text = "Leave match"
		return
	Net.leave_match()
	left.emit()
