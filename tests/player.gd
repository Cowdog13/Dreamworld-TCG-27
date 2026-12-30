extends Node
## Plays through the real screens as one player, for tests/two_players.sh.
## Arguments after "--": --name=<username> --role=<host|guest> [--shots=<dir>]

var opts := {}
var main: Control


func _ready() -> void:
	for arg in OS.get_cmdline_user_args():
		var pair := arg.trim_prefix("--").split("=", true, 1)
		opts[pair[0]] = pair[1] if pair.size() > 1 else ""
	get_tree().create_timer(280.0, true, false, true).timeout.connect(func(): fail("timed out"))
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

	await until(func(): return not node("Find").disabled, "the decks")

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

	# A whole game, one deck each.
	select_deck("Asylum" if opts.role == "host" else "Outlander")
	press("Find")
	await status("Looking for an opponent…")
	await shot("searching")
	await screen("Match")
	await until(func(): return not table().view.is_empty(), "the table")
	check(text("YouName") == opts.name, "own name is wrong")
	check(text("OpponentName") == opts.opponent, "opponent is " + text("OpponentName"))
	await play_match(0)
	check(text("Status") in ["You win!", "You lose."], "no result")
	print("%s: %s on turn %d with %s to %s" % [
		opts.name, text("Status"), table().view.turn, text("YouMorale"), text("OpponentMorale")])
	await shot("over")
	press("Leave")
	await screen("Lobby")

	# A second game, which the guest leaves during turn 2.
	await until(func(): return not node("Find").disabled, "the decks")
	check(node("Deck").get_item_text(node("Deck").selected) == Net.deck, "forgot the deck")
	press("Find")
	await screen("Match")
	await until(func(): return not table().view.is_empty(), "the table")
	await play_match(2)
	if opts.role == "guest":
		press("Leave")
		check(main.screen.scene_file_path.ends_with("match.tscn"), "left without asking")
		press("Leave")
	else:
		await status("You win!")
		press("Leave")
	await screen("Lobby")


## Plays by pressing the same buttons a person would, until the game ends or a turn begins.
func play_match(stop_at_turn: int) -> void:
	var shots := {}
	Engine.time_scale = 1.0 if opts.has("shots") else 8.0
	var give_up := Time.get_ticks_msec() + 240000
	while true:
		if Time.get_ticks_msec() > give_up:
			await fail("the game got stuck: " + text("Status"))
		await get_tree().process_frame
		var view: Dictionary = table().view
		if not table().showing:
			check_cards(view)
		if table().showing:
			if view.turn == 3 and not shots.has("combat"):
				shots.combat = true
				await shot("combat")
			continue
		if view.phase == "over" or (stop_at_turn > 0 and view.turn >= stop_at_turn):
			break
		if not node("Main").visible:
			continue
		if not shots.has(view.phase + str(view.turn)):
			shots[view.phase + str(view.turn)] = true
			if view.turn < 4:
				await shot("%s-turn-%d" % [view.phase, view.turn])
		match view.phase:
			"mulligan":
				node("Hand").get_child(0).pressed.emit()
				check(text("Main") == "Replace 1", "mulligan button says " + text("Main"))
			"dreamplane":
				if view.turn == 2 and opts.role == "guest":
					press("Other")
					await changed(view)
					continue
			"placement":
				if place_one():
					if not shots.has("selected"):
						shots.selected = true
						await shot("selected")
					empty_space().pressed.emit()
					await changed(view)
					continue
		press("Main")
		await changed(view)
	Engine.time_scale = 1.0


## Every one of the player's 30 cards must be in exactly one place.
func check_cards(view: Dictionary) -> void:
	var ids := {}
	var seen: Array = view.hand + view.you.board[0] + view.you.board[1]
	seen = seen.filter(func(card): return card != null)
	for card: Dictionary in seen:
		ids[card.id] = true
	check(ids.size() == seen.size(), "the same card is in two places")
	var total: int = seen.size() + int(view.you.deck_count + view.you.discard_count)
	check(total == 30, "there are %d cards" % total)
	check(view.hand.size() == view.you.hand_count, "hand count is wrong")


## Picks the first card that can be played. Returns whether there was one.
func place_one() -> bool:
	if empty_space() == null:
		return false
	for card in node("Hand").get_children():
		if card.card.why_not == "":
			card.pressed.emit()
			return true
	return false


func empty_space() -> Button:
	for space in table().spaces.you[0] + table().spaces.you[1]:
		if space.card.is_empty():
			return space
	return null


func changed(view: Dictionary) -> void:
	await until(func(): return not is_same(table().view, view), "an answer from the server", true)


func table() -> Control:
	return main.screen


func select_deck(deck: String) -> void:
	for i in node("Deck").item_count:
		if node("Deck").get_item_text(i) == deck:
			node("Deck").select(i)
			return
	fail("no deck called " + deck)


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


func until(done: Callable, what: String, quiet := false) -> void:
	var give_up := Time.get_ticks_msec() + 20000
	while not done.call():
		if Time.get_ticks_msec() > give_up:
			await fail("never saw %s; status is '%s'" % [what, text("Status")])
		await get_tree().process_frame
	if not quiet:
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
