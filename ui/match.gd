extends Control
## The empty table. The game itself will be built here.

signal left


func _ready() -> void:
	%You.text = Net.username
	%Wave.pressed.connect(_on_wave)
	%Leave.pressed.connect(_on_leave)
	Net.opponent_joined.connect(_on_opponent_joined)
	Net.opponent_left.connect(_on_opponent_left)
	Net.message_received.connect(_on_message)


func _on_opponent_joined(username: String) -> void:
	%Opponent.text = username
	%Status.text = "Both players are connected."
	%Wave.disabled = false


func _on_opponent_left(username: String) -> void:
	%Status.text = "%s left the match." % username
	%Wave.disabled = true


func _on_wave() -> void:
	Net.send("wave")
	%Status.text = "You waved."


func _on_message(kind: String, _data: Dictionary) -> void:
	if kind == "wave":
		%Status.text = "%s waved at you!" % Net.opponent


func _on_leave() -> void:
	Net.leave_match()
	left.emit()
