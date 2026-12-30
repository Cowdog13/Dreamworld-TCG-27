extends Node
## The only script that talks to the game server.
##
## Screens use the functions and signals here and never touch Nakama directly,
## so the server behind them can be replaced by rewriting this one file.

signal signed_in
## reason is empty when the player chose to sign out.
signal signed_out(reason: String)
signal match_joined
signal match_failed(reason: String)
## The game server's rules sent something. ui/match.gd handles each kind.
signal message_received(kind: String, data: Dictionary)

const MATCH_QUERY := "+properties.mode:casual"
const GAME_MESSAGE := 1
## How long to wait for a matched opponent who never arrives.
const OPPONENT_TIMEOUT_SEC := 10.0

var username := ""
var opponent := ""
## The last deck the player searched with.
var deck := ""

var _client: NakamaClient
var _socket: NakamaSocket
var _ticket := ""
var _match_id := ""
var _joining := false
var _searching := false


func _ready() -> void:
	var host: String = ProjectSettings.get_setting("dreamworld/server/host")
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--server="):
			host = arg.trim_prefix("--server=")
	# Errors only: the add-on's debug log would print sign-in requests.
	_client = Nakama.create_client(
		ProjectSettings.get_setting("dreamworld/server/key"),
		host,
		ProjectSettings.get_setting("dreamworld/server/port"),
		ProjectSettings.get_setting("dreamworld/server/scheme"),
		5,
		NakamaLogger.LOG_LEVEL.ERROR)


## Creates an account and signs in. Returns an error to show, or "" on success.
func sign_up(email: String, password: String, new_username: String) -> String:
	return await _authenticate(email, password, new_username, true)


## Returns an error to show, or "" on success.
func sign_in(email: String, password: String) -> String:
	return await _authenticate(email, password, null, false)


func sign_out() -> void:
	_drop_connection()
	signed_out.emit("")


## Returns {decks: names to choose from, problem: why there are none, or ""}.
func list_decks() -> Dictionary:
	var reply: NakamaAPI.ApiRpc = await _socket.rpc_async("decks")
	if reply.is_exception():
		return {"decks": [], "problem": "The game server doesn't know the rules yet. Start it again with the command in the README."}
	return JSON.parse_string(reply.payload)


## Joins the queue. match_joined or match_failed follows once there is a result.
func find_match(with_deck: String) -> void:
	if _searching or _joining or _match_id != "":
		return
	_searching = true
	deck = with_deck
	var ticket: NakamaRTAPI.MatchmakerTicket = await _socket.add_matchmaker_async(
		MATCH_QUERY, 2, 2, {"mode": "casual", "deck": deck})
	if ticket.is_exception():
		_searching = false
		match_failed.emit("Could not join the queue. Please try again.")
	elif _searching:
		_ticket = ticket.ticket
	elif not _joining and _match_id == "":
		# Cancelled while the request was on its way.
		await _socket.remove_matchmaker_async(ticket.ticket)


func cancel_search() -> void:
	_searching = false
	if _ticket != "":
		var ticket := _ticket
		_ticket = ""
		await _socket.remove_matchmaker_async(ticket)


func leave_match() -> void:
	var id := _match_id
	_match_id = ""
	opponent = ""
	if id != "" and _socket:
		await _socket.leave_match_async(id)


## Sends a move to the game server, which decides whether it is allowed.
func send(kind: String, data: Dictionary = {}) -> void:
	if _match_id != "":
		_socket.send_match_state_async(
			_match_id, GAME_MESSAGE, JSON.stringify({"kind": kind, "data": data}))


func _authenticate(email: String, password: String, new_username: Variant, create: bool) -> String:
	var session: NakamaSession = await _client.authenticate_email_async(
		email, password, new_username, create)
	if session.is_exception():
		return _describe(session.get_exception())
	if create and not session.created:
		return "That email already has an account. Sign in instead."

	_drop_connection()
	var socket := Nakama.create_socket_from(_client)
	var result: NakamaAsyncResult = await socket.connect_async(session)
	if result.is_exception():
		return "Signed in, but could not open a live connection. Please try again."
	_socket = socket
	_socket.closed.connect(_on_closed)
	_socket.received_matchmaker_matched.connect(_on_matched)
	_socket.received_match_presence.connect(_on_presence)
	_socket.received_match_state.connect(_on_match_state)
	username = session.username
	signed_in.emit()
	return ""


func _describe(error: NakamaException) -> String:
	if error.status_code < 100:  # Not an HTTP status: the request never got an answer.
		return "Can't reach the game server. Is it running?"
	match error.grpc_status_code:
		5:
			return "No account with that email. Create one first."
		16:
			return "Wrong email or password."
	return error.message


func _drop_connection() -> void:
	if _socket:
		_socket.closed.disconnect(_on_closed)
		_socket.received_matchmaker_matched.disconnect(_on_matched)
		_socket.received_match_presence.disconnect(_on_presence)
		_socket.received_match_state.disconnect(_on_match_state)
		_socket.close()
	_socket = null
	username = ""
	opponent = ""
	_ticket = ""
	_match_id = ""
	_joining = false
	_searching = false


func _on_closed() -> void:
	_drop_connection()
	signed_out.emit("Lost the connection to the server.")


func _on_matched(matched: NakamaRTAPI.MatchmakerMatched) -> void:
	if not _searching:
		return  # Cancelled just as the match was made.
	_searching = false
	_ticket = ""
	_joining = true
	opponent = ""
	var socket := _socket
	var joined: NakamaRTAPI.Match = await socket.join_matched_async(matched)
	if socket != _socket:
		return  # Signed out while joining.
	_joining = false
	if joined.is_exception():
		match_failed.emit("Could not join the match. Please try again.")
		return
	_match_id = joined.match_id
	match_joined.emit()
	_add_players(joined.presences)

	var id := _match_id
	await get_tree().create_timer(OPPONENT_TIMEOUT_SEC).timeout
	if _match_id == id and opponent == "":
		leave_match()
		match_failed.emit("Your opponent didn't show up. Please try again.")


func _on_presence(event: NakamaRTAPI.MatchPresenceEvent) -> void:
	if event.match_id != _match_id:
		return
	_add_players(event.joins)


func _add_players(players: Array) -> void:
	for player in players:
		if player.username != username and opponent == "":
			opponent = player.username


func _on_match_state(state: NakamaRTAPI.MatchData) -> void:
	if state.match_id != _match_id or state.op_code != GAME_MESSAGE:
		return
	var message: Variant = JSON.parse_string(state.data)
	if message is Dictionary and message.get("kind") is String and message.get("data") is Dictionary:
		message_received.emit(message.kind, message.data)
