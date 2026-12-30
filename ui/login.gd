extends CenterContainer

@onready var email: LineEdit = %Email
@onready var password: LineEdit = %Password
@onready var username: LineEdit = %Username
@onready var status: Label = %Status


func _ready() -> void:
	%SignIn.pressed.connect(_on_sign_in)
	%SignUp.pressed.connect(_on_sign_up)
	password.text_submitted.connect(func(_text): _on_sign_in())
	email.grab_focus()


func _on_sign_in() -> void:
	if _check(false):
		_finish(await Net.sign_in(email.text.strip_edges(), password.text))


func _on_sign_up() -> void:
	if _check(true):
		_finish(await Net.sign_up(
			email.text.strip_edges(), password.text, username.text.strip_edges()))


func _check(creating: bool) -> bool:
	if %SignIn.disabled:
		return false
	if not email.text.contains("@"):
		status.text = "Enter your email address."
	elif password.text.length() < 8:
		status.text = "Passwords are at least 8 characters."
	elif creating and username.text.strip_edges() == "":
		status.text = "Pick a username for your new account."
	else:
		status.text = "Connecting…"
		_set_busy(true)
		return true
	return false


func _finish(error: String) -> void:
	status.text = error
	_set_busy(false)


func _set_busy(busy: bool) -> void:
	%SignIn.disabled = busy
	%SignUp.disabled = busy
