extends CenterContainer

var searching := false


func _ready() -> void:
	%Welcome.text = "Welcome, %s" % Net.username
	%Find.pressed.connect(_on_find)
	%SignOut.pressed.connect(Net.sign_out)


func _on_find() -> void:
	searching = not searching
	%Find.text = "Cancel" if searching else "Find match"
	%Status.text = "Looking for an opponent…" if searching else ""
	if searching:
		Net.find_match()
	else:
		Net.cancel_search()
