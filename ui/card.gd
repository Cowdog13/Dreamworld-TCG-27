class_name CardView
extends Button
## One card, or one empty space on the board. Artwork can go behind the labels later.

const FACTION_COLORS := {
	"Asylum": Color("3f7fd0"),
	"Authority": Color("c9a227"),
	"Havoc": Color("c8423b"),
	"Outlander": Color("4c9a52"),
	"Sect13": Color("8a55c2"),
	"Mercenary": Color("8b9099"),
}
const EMPTY := Color("343a46")

var card := {}
var _style := StyleBoxFlat.new()


func _init() -> void:
	_style.set_corner_radius_all(6)
	for state in ["normal", "hover", "pressed", "disabled", "hover_pressed"]:
		add_theme_stylebox_override(state, _style)


## An empty dictionary shows an empty space.
func show_card(new_card: Dictionary) -> void:
	card = new_card
	%Face.visible = not card.is_empty()
	%Hit.text = ""
	modulate = Color.WHITE
	unmark()
	if card.is_empty():
		tooltip_text = ""
		return
	%Cost.text = "%d" % card.cost
	%Name.text = card.name
	%Kind.text = card.faction
	if card.faction != "Mercenary":
		%Kind.text += "  (needs %d)" % card.dedication
	%Attack.text = "%d" % card.attack
	%Initiative.text = "%d" % card.initiative
	%Defense.text = "%d" % card.defense
	%Defense.modulate = Color("ff8a7a") if card.defense < card.max_defense else Color.WHITE
	%Backlash.text = "%d" % card.backlash
	tooltip_text = "%s\n%s, %s\nCosts %d energy, needs %d dedication\nAttack %d, initiative %d, defense %d of %d\nBacklash: lose %d Morale when it dies" % [
		card.name, card.faction, card.category, card.cost, card.dedication,
		card.attack, card.initiative, card.defense, card.max_defense, card.backlash]


func mark(color: Color) -> void:
	_style.border_color = color
	_style.set_border_width_all(4)


func unmark() -> void:
	var color: Color = EMPTY if card.is_empty() else FACTION_COLORS.get(card.faction, EMPTY)
	_style.bg_color = Color("1d212a") if card.is_empty() else color.darkened(0.65)
	_style.border_color = color
	_style.set_border_width_all(2)


func show_hit(damage: int) -> void:
	%Hit.text = "-%d" % damage
