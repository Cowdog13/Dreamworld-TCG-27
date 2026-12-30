extends Node
## Plays through the real screens as one player, for tests/two_players.sh.
## Arguments after "--": --name=<username> --role=<host|guest> [--shots=<dir>]

var opts := {}
var main: Control


func _ready() -> void:
	for arg in OS.get_cmdline_user_args():
		var pair := arg.trim_prefix("--").split("=", true, 1)
		opts[pair[0]] = pair[1] if pair.size() > 1 else ""
	get_tree().create_timer(45.0).timeout.connect(func(): fail("timed out"))
	main = preload("res://ui/main.tscn").instantiate()
	add_child(main)
	await play()
	print("PASS ", opts.name)
	get_tree().quit(0)


func play() -> void:
	var email: String = opts.name + "@example.com"
	await login(email, "correct-horse", "")
	await status("No account with that email. Create one first.")
	await login(email, "correct-horse", opts.name)
	await screen("Lobby")

	# Signing out and back in, with a wrong password first.
	press("SignOut")
	await screen("Login")
	await login(email, "wrong-password", "")
	await status("Wrong email or password.")
	await login("other-" + email, "correct-horse", opts.name)
	await status("Username is already in use.")
	await login(email, "correct-horse", "")
	await screen("Lobby")
	await shot("lobby")

	# The host cancels a search, then stays idle while the guest is searching.
	# If the cancelled ticket were still queued, the guest would be matched alone.
	if opts.role == "host":
		press("Find")
		await pause(0.5)
		press("Find")
		await pause(6.0)
		check(main.screen.scene_file_path.ends_with("lobby.tscn"), "matched after cancelling")
	else:
		await pause(2.0)

	press("Find")
	await status("Looking for an opponent…")
	await shot("searching")
	await screen("Match")
	await status("Both players are connected.")
	check(text("You") == opts.name, "own name is wrong")
	check(text("Opponent") == opts.opponent, "opponent is " + text("Opponent"))
	await pause(1.0)
	await shot("match")
	if opts.role == "host":
		press("Wave")
		await status(opts.opponent + " waved at you!")
		await status(opts.opponent + " left the match.")
		press("Leave")
	else:
		await status(opts.opponent + " waved at you!")
		await shot("wave")
		press("Wave")
		await pause(1.0)
		press("Leave")
	await screen("Lobby")


func login(email: String, password: String, username: String) -> void:
	node("Email").text = email
	node("Password").text = password
	node("Username").text = username
	if username == "" and not has_meta("shot"):
		set_meta("shot", true)
		await shot("login")
	press("SignIn" if username == "" else "SignUp")


func node(id: String) -> Node:
	return main.screen.get_node("%" + id)


func text(id: String) -> String:
	return node(id).text


func press(id: String) -> void:
	check(not node(id).disabled, id + " is disabled")
	node(id).pressed.emit()


func screen(id: String) -> void:
	await until(func(): return main.screen.scene_file_path.get_file() == id.to_lower() + ".tscn", "screen " + id)


func status(expected: String) -> void:
	await until(func(): return text("Status") == expected, "status '%s'" % expected)


func until(done: Callable, what: String) -> void:
	var give_up := Time.get_ticks_msec() + 20000
	while not done.call():
		if Time.get_ticks_msec() > give_up:
			await fail("never saw %s; status is '%s'" % [what, text("Status")])
		await get_tree().process_frame
	print("%s: %s" % [opts.name, what])


func pause(seconds: float) -> void:
	await get_tree().create_timer(seconds).timeout


func shot(id: String) -> void:
	if opts.has("shots"):
		await pause(0.2)
		await RenderingServer.frame_post_draw
		get_viewport().get_texture().get_image().save_png("%s/%s-%s.png" % [opts.shots, opts.role, id])


func check(ok: bool, message: String) -> void:
	if not ok:
		fail(message)


func fail(message: String) -> void:
	print("FAIL %s: %s" % [opts.name, message])
	get_tree().quit(1)
	await get_tree().create_timer(60.0).timeout
