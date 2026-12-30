extends Control
## Shows one screen at a time, following what happens on the network.

const LOGIN := preload("res://ui/login.tscn")
const LOBBY := preload("res://ui/lobby.tscn")
const MATCH := preload("res://ui/match.tscn")

var screen: Control


func _ready() -> void:
	Net.signed_in.connect(func(): show_screen(LOBBY))
	Net.signed_out.connect(func(reason): show_screen(LOGIN, reason))
	Net.match_joined.connect(func(): show_screen(MATCH))
	Net.match_failed.connect(func(reason): show_screen(LOBBY, reason))
	show_screen(LOGIN)


func show_screen(scene: PackedScene, message := "") -> void:
	if screen:
		screen.queue_free()
	screen = scene.instantiate()
	add_child(screen)
	if message != "":
		screen.get_node("%Status").text = message
	if screen.has_signal("left"):
		screen.left.connect(func(): show_screen(LOBBY))
