// The rules of Dreamworld, run by the game server so that players can't cheat.
//
// Cards and decks are not in here: they are the spreadsheets in the cards folder.
// The file has four parts: reading those spreadsheets, the rules, what each player
// is allowed to see, and the hooks that Nakama (the server) calls.

const STARTING_MORALE = 50;
const WINNING_MORALE = 100;
const STARTING_HAND = 4;
const EMPTY_DECK_DAMAGE = 3; // Morale lost for each card you should draw but can't.
const INITIATIVES = 4;
const ROWS = 2; // Row 0 is the front row, row 1 the back row.
const COLUMNS = 4; // Column 0 faces the opponent's column 0.
const DECK_SIZES = { Base: 1, Dreamplane: 10, Dreamshape: 30 };
const MAX_COPIES = { Base: 1, Dreamplane: 2, Dreamshape: 3 };


// ---------------------------------------------------------------- Cards and decks

function parseCsv(text, file, columns) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  text = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n") + "\n";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += c; i++; }
      else quoted = false;
    } else if (c === '"') {
      quoted = true;
    } else if (c === "," || c === "\n") {
      row.push(cell.trim());
      cell = "";
      if (c === "\n") {
        if (row.some(function (value) { return value !== ""; })) rows.push(row);
        row = [];
      }
    } else {
      cell += c;
    }
  }
  const header = rows.shift() || [];
  columns.forEach(function (name) {
    if (header.indexOf(name) < 0) {
      throw new Error(file + ' has no "' + name + '" column. Save it as a comma-separated CSV with the original column names.');
    }
  });
  return rows.map(function (values) {
    const record = {};
    header.forEach(function (name, i) { record[name] = values[i] || ""; });
    return record;
  });
}

// Turns one spreadsheet row into a card, or explains what is wrong with it.
function makeCard(row) {
  function number(column, lowest, highest, blank) {
    const text = row[column];
    if (text === "" && blank !== undefined) return blank;
    const value = Number(text);
    if (text === "" || Math.floor(value) !== value || value < lowest || value > highest) {
      throw new Error("cards.csv: " + row.Type + ' "' + row.Name + '" needs a whole number from ' +
        lowest + " to " + highest + " in the " + column + ' column, not "' + text + '".');
    }
    return value;
  }
  const card = {
    name: row.Name,
    type: row.Type,
    faction: row.Faction,
    category: row.Category,
    legendary: row.Legendary.toLowerCase() === "yes",
  };
  if (row.Type === "Dreamshape") {
    card.cost = number("Cost", 0, 999);
    card.dedication = number("Dedication", 0, 99); // Dedication it needs.
    card.initiative = number("Initiative", 1, INITIATIVES);
    card.backlash = number("Backlash", 0, 999);
    card.attack = number("Damage", 0, 999);
    card.defense = number("Defense", 1, 999);
    card.max_defense = card.defense;
  } else {
    card.mentality = number("Mentality", 0, 999); // Energy on the turn it is on top.
    card.tenacity = number("Tenacity", 0, 999); // Energy on every other turn.
    card.dedication = number("Dedication", 0, 99, 1); // Dedication it gives.
  }
  const effects = [row.Effect1, row.Effect2, row.Effect3].filter(function (effect) {
    return effect && effect !== "None";
  });
  // Every Base has an effect. They are playable for their energy; the effect does nothing yet.
  if (effects.length > 0 && row.Type !== "Base") {
    throw new Error("cards.csv: " + row.Type + ' "' + row.Name + "\" has an effect, and the game can't play effects yet.");
  }
  return card;
}

// Reads both spreadsheets. Returns { "Deck name": { Base: [cards], Dreamplane: [cards], Dreamshape: [cards] } }.
function loadDecks(cardsText, decksText) {
  const rows = {};
  parseCsv(cardsText, "cards.csv", ["Name", "Type", "Faction", "Category", "Legendary", "Dedication", "Cost",
    "Initiative", "Backlash", "Damage", "Defense", "Mentality", "Tenacity", "Effect1", "Effect2", "Effect3"])
    .forEach(function (row) {
      const key = row.Type + "/" + row.Name;
      if (rows[key]) throw new Error("cards.csv has two " + row.Type + 's named "' + row.Name + '".');
      rows[key] = row;
    });

  const decks = {};
  parseCsv(decksText, "decks.csv", ["Deck", "Type", "Card", "Copies"]).forEach(function (line) {
    const where = 'decks.csv: deck "' + line.Deck + '" ';
    const copies = Number(line.Copies);
    const row = rows[line.Type + "/" + line.Card];
    if (!DECK_SIZES[line.Type]) {
      throw new Error(where + 'has a card of type "' + line.Type + '". Use Base, Dreamplane or Dreamshape.');
    }
    if (!row) throw new Error(where + "uses the " + line.Type + ' "' + line.Card + '", which is not in cards.csv.');
    if (Math.floor(copies) !== copies || copies < 1) throw new Error(where + "needs a number of copies for " + line.Card + ".");
    const deck = decks[line.Deck] = decks[line.Deck] || { Base: [], Dreamplane: [], Dreamshape: [] };
    for (let i = 0; i < copies; i++) deck[line.Type].push(makeCard(row));
    const total = deck[line.Type].filter(function (card) { return card.name === line.Card; }).length;
    if (total > MAX_COPIES[line.Type]) {
      throw new Error(where + "has " + total + " copies of " + line.Card + ". The most allowed is " + MAX_COPIES[line.Type] + ".");
    }
  });
  if (Object.keys(decks).length === 0) throw new Error("decks.csv has no decks in it.");
  Object.keys(decks).forEach(function (name) {
    Object.keys(DECK_SIZES).forEach(function (type) {
      if (decks[name][type].length !== DECK_SIZES[type]) {
        throw new Error('decks.csv: deck "' + name + '" has ' + decks[name][type].length + " " + type +
          " cards. It needs " + DECK_SIZES[type] + ".");
      }
    });
  });
  return decks;
}


// ---------------------------------------------------------------- The rules
//
// Players are numbered 0 and 1 (their "seat"). A game moves through these phases:
//   choose_first -> mulligan -> placement (turn 1) -> combat
//   then every turn: dreamplane -> placement -> combat, until someone wins: over
// Combat needs no input yet, so it resolves as soon as both players have placed.

function roll(sides) {
  return Math.floor(Math.random() * sides) + 1;
}

function shuffle(cards) {
  for (let i = cards.length - 1; i > 0; i--) {
    const j = roll(i + 1) - 1;
    const card = cards[i];
    cards[i] = cards[j];
    cards[j] = card;
  }
}

function newPlayer(name, deck) {
  let id = 0;
  function own(card) {
    const copy = JSON.parse(JSON.stringify(card));
    copy.id = ++id; // Unique among this player's cards.
    return copy;
  }
  const player = {
    name: name,
    morale: STARTING_MORALE,
    energy: 0,
    deck: deck.Dreamshape.map(own),
    hand: [],
    discard: [],
    board: [],
    planes: deck.Dreamplane.map(own), // The Dreamplane deck.
    plane_discard: [],
    stack: [own(deck.Base[0])], // The Base and Dreamplanes in play. The last one is on top.
    can_pass: false,
    ready: false, // Has finished the mulligan.
    played_legendary: false,
  };
  for (let row = 0; row < ROWS; row++) {
    player.board.push([]);
    for (let column = 0; column < COLUMNS; column++) player.board[row].push(null);
  }
  shuffle(player.deck);
  shuffle(player.planes);
  return player;
}

// Each of the two seats is { name, deck }, with a deck from loadDecks.
function newGame(seats) {
  const game = {
    players: seats.map(function (seat) { return newPlayer(seat.name, seat.deck); }),
    phase: "choose_first",
    turn: 0,
    first: 0, // Who has priority this turn.
    active: 0, // Whose decision the game is waiting for. Ignored during the mulligan.
    winner: -1,
    events: [], // What happened since the players were last told.
  };
  let rolls;
  do {
    rolls = [roll(6), roll(6)];
    say(game, game.players[0].name + " rolled " + rolls[0] + ". " + game.players[1].name + " rolled " + rolls[1] + ".");
  } while (rolls[0] === rolls[1]);
  game.active = rolls[0] > rolls[1] ? 0 : 1;
  return game;
}

function say(game, text) {
  game.events.push({ text: text });
}

// Applies one player's decision. Returns why it isn't allowed, or "" if it happened.
function act(game, seat, kind, data) {
  const player = game.players[seat];
  const phases = { choose_first: "choose_first", mulligan: "mulligan", dreamplane: "dreamplane",
    play: "placement", end_placement: "placement" };
  if (!phases[kind] || phases[kind] !== game.phase) return "You can't do that now.";
  if (game.phase === "mulligan" ? player.ready : seat !== game.active) return "Wait for your opponent.";

  if (kind === "choose_first") return chooseFirst(game, seat, data.first === true);
  if (kind === "mulligan") return mulligan(game, player, data.cards);
  if (kind === "dreamplane") return chooseDreamplane(game, seat, data.pass === true);
  if (kind === "play") return play(game, player, data);
  return endPlacement(game, seat);
}

function chooseFirst(game, seat, goFirst) {
  game.first = goFirst ? seat : 1 - seat;
  say(game, game.players[game.first].name + " goes first.");
  game.players.forEach(function (player) { draw(game, player, STARTING_HAND); });
  game.phase = "mulligan";
  return "";
}

// Sets aside any of the starting cards, draws as many new ones, then shuffles the old ones back.
function mulligan(game, player, ids) {
  if (!Array.isArray(ids)) return "Choose which cards to replace.";
  const aside = player.hand.filter(function (card) { return ids.indexOf(card.id) >= 0; });
  player.hand = player.hand.filter(function (card) { return ids.indexOf(card.id) < 0; });
  draw(game, player, aside.length);
  player.deck = player.deck.concat(aside);
  shuffle(player.deck);
  player.ready = true;
  say(game, aside.length === 0 ? player.name + " kept their hand."
    : player.name + " replaced " + aside.map(function (card) { return card.name; }).join(", ") + ".");
  if (game.players[0].ready && game.players[1].ready) startTurn(game);
  return "";
}

function draw(game, player, count) {
  const drawn = player.deck.splice(0, count);
  player.hand = player.hand.concat(drawn);
  const damage = (count - drawn.length) * EMPTY_DECK_DAMAGE;
  if (damage > 0) {
    player.morale -= damage;
    say(game, player.name + " has no cards left to draw and loses " + damage + " Morale.");
  }
}

function startTurn(game) {
  game.turn++;
  if (game.turn > 1) game.first = 1 - game.first;
  say(game, "Turn " + game.turn + ". " + game.players[game.first].name + " has priority.");
  game.players.forEach(function (player) {
    draw(game, player, 1);
    player.played_legendary = false;
    if (game.turn > 1) flipDreamplane(game, player);
    gainEnergy(player);
  });
  game.phase = game.turn > 1 ? "dreamplane" : "placement";
  game.active = game.first;
  if (game.phase === "dreamplane") skipDreamplaneChoices(game);
}

// Puts the next Dreamplane on top of the stack. Once that deck is empty, the bottom
// (oldest) card of the stack moves to the top instead, and counts as newly played.
// Any Dreamplane can be passed, but never the Base.
function flipDreamplane(game, player) {
  const reused = player.planes.length === 0;
  const card = reused ? player.stack.shift() : player.planes.shift();
  player.stack.push(card);
  player.can_pass = card.type !== "Base";
  say(game, player.name + (reused ? " reused " : " flipped ") + card.name + ".");
}

// Energy is set afresh every turn, so what was left over is lost.
function gainEnergy(player) {
  player.energy = player.stack.reduce(function (sum, card, i) {
    return sum + (i === player.stack.length - 1 ? card.mentality : card.tenacity);
  }, 0);
}

function chooseDreamplane(game, seat, pass) {
  const player = game.players[seat];
  if (pass) {
    const card = player.stack.pop();
    player.plane_discard.push(card);
    say(game, player.name + " passed " + card.name + ".");
    flipDreamplane(game, player);
    gainEnergy(player);
  }
  player.can_pass = false; // Once per turn.
  skipDreamplaneChoices(game);
  return "";
}

// Waits for the next player who has a Dreamplane they could pass, or moves on to placement.
function skipDreamplaneChoices(game) {
  if (game.players[game.first].can_pass) game.active = game.first;
  else if (game.players[1 - game.first].can_pass) game.active = 1 - game.first;
  else {
    game.phase = "placement";
    game.active = game.first;
  }
}

function dedication(player, faction) {
  return player.stack.reduce(function (sum, card) {
    return sum + (card.faction === faction ? card.dedication : 0);
  }, 0);
}

// Returns why the player can't play this card at the moment, or "" if they can.
function whyNot(player, card) {
  if (card.cost > player.energy) return "Costs " + card.cost + " energy. You have " + player.energy + ".";
  if (card.faction !== "Mercenary" && dedication(player, card.faction) < card.dedication) {
    return "Needs " + card.dedication + " " + card.faction + " dedication. You have " + dedication(player, card.faction) + ".";
  }
  if (card.legendary && (player.played_legendary || player.stack[player.stack.length - 1].legendary)) {
    return "You can only play one Legendary each turn.";
  }
  return "";
}

function play(game, player, data) {
  const card = player.hand.filter(function (held) { return held.id === data.card; })[0];
  if (!card) return "That card isn't in your hand.";
  const row = [0, 1].indexOf(data.row) >= 0 ? player.board[data.row] : null;
  if (!row || [0, 1, 2, 3].indexOf(data.column) < 0) return "That isn't a space on the board.";
  if (row[data.column]) return "That space is taken.";
  const reason = whyNot(player, card);
  if (reason) return reason;

  player.energy -= card.cost;
  player.played_legendary = player.played_legendary || card.legendary;
  player.hand = player.hand.filter(function (held) { return held !== card; });
  row[data.column] = card;
  say(game, player.name + " placed " + card.name + ".");
  return "";
}

function endPlacement(game, seat) {
  if (seat === game.first) {
    game.active = 1 - seat;
    return "";
  }
  if (!checkWinner(game, false)) {
    combat(game);
    if (!checkWinner(game, true)) startTurn(game);
  }
  return "";
}

function combat(game) {
  for (let initiative = 1; initiative <= INITIATIVES; initiative++) attackPhase(game, initiative);
}

// Everything attacking in a phase picks its target first and then hits at the same time,
// so two Dreamshapes can kill each other.
function attackPhase(game, initiative) {
  const attacks = [];
  const lines = [];
  game.players.forEach(function (player, seat) {
    player.board.forEach(function (row, r) {
      row.forEach(function (card, column) {
        if (!card || card.initiative !== initiative) return;
        const enemy = game.players[1 - seat];
        const targetRow = enemy.board[0][column] ? 0 : enemy.board[1][column] ? 1 : -1; // -1 is Morale.
        attacks.push({ seat: seat, row: r, column: column, target_row: targetRow, damage: card.attack });
        lines.push(card.name + " hits " + (targetRow < 0 ? enemy.name + "'s Morale" : enemy.board[targetRow][column].name) +
          " for " + card.attack + ".");
      });
    });
  });
  if (attacks.length === 0) return;

  attacks.forEach(function (attack) {
    const enemy = game.players[1 - attack.seat];
    if (attack.target_row < 0) enemy.morale -= attack.damage;
    else enemy.board[attack.target_row][attack.column].defense -= attack.damage;
  });
  removeDead(game, lines);
  game.events.push({
    text: "Initiative " + initiative + ": " + lines.join(" "),
    initiative: initiative,
    attacks: attacks,
    boards: JSON.parse(JSON.stringify([game.players[0].board, game.players[1].board])),
    morale: [game.players[0].morale, game.players[1].morale],
  });
}

function removeDead(game, lines) {
  game.players.forEach(function (player) {
    player.board.forEach(function (row) {
      row.forEach(function (card, column) {
        if (!card || card.defense > 0) return;
        row[column] = null;
        card.defense = card.max_defense;
        player.discard.push(card);
        player.morale -= card.backlash;
        lines.push(card.name + " dies and " + player.name + " loses " + card.backlash + " Morale.");
      });
    });
  });
}

// The game ends if anyone is at 0 Morale or less, and one player is ahead. Reaching the
// winning Morale only counts at the end of a turn.
function checkWinner(game, endOfTurn) {
  const a = game.players[0].morale, b = game.players[1].morale;
  const reachedGoal = endOfTurn && Math.max(a, b) >= WINNING_MORALE;
  if (a === b || (Math.min(a, b) > 0 && !reachedGoal)) return false;
  endGame(game, a > b ? 0 : 1);
  return true;
}

function endGame(game, winner) {
  game.phase = "over";
  game.winner = winner;
  say(game, game.players[winner].name + " wins!");
}


// ---------------------------------------------------------------- What a player sees

// Leaves out the opponent's hand and the order of both decks. In "events", and nowhere
// else, players are listed by seat; "seat" tells the player which one is theirs.
function viewFor(game, seat) {
  function side(player) {
    const factions = {};
    player.stack.forEach(function (card) { factions[card.faction] = dedication(player, card.faction); });
    return {
      name: player.name,
      morale: player.morale,
      energy: player.energy,
      dedication: factions,
      hand_count: player.hand.length,
      deck_count: player.deck.length,
      plane_count: player.planes.length,
      discard_count: player.discard.length,
      stack: player.stack,
      board: player.board,
    };
  }
  const me = game.players[seat];
  return {
    seat: seat,
    phase: game.phase,
    turn: game.turn,
    first: game.first === seat,
    my_move: game.phase === "mulligan" ? !me.ready : game.phase !== "over" && game.active === seat,
    won: game.winner === seat,
    you: side(me),
    opponent: side(game.players[1 - seat]),
    hand: me.hand.map(function (card) {
      const shown = JSON.parse(JSON.stringify(card));
      shown.why_not = whyNot(me, card);
      return shown;
    }),
  };
}


// ---------------------------------------------------------------- Nakama hooks

const MESSAGE = 1; // The op code used by net/net.gd.
const TICKS_PER_SECOND = 5;
const JOIN_TIMEOUT_TICKS = 20 * TICKS_PER_SECOND;

function InitModule(ctx, logger, nk, initializer) {
  initializer.registerRpc("decks", rpcDecks);
  initializer.registerMatchmakerMatched(matchmakerMatched);
  initializer.registerMatch("dreamworld", {
    matchInit: matchInit,
    matchJoinAttempt: matchJoinAttempt,
    matchJoin: matchJoin,
    matchLeave: matchLeave,
    matchLoop: matchLoop,
    matchTerminate: matchTerminate,
    matchSignal: matchSignal,
  });
}

// Read again for every match, so edited cards count from the next match on.
function readDecks(nk) {
  return loadDecks(nk.fileRead("cards/cards.csv"), nk.fileRead("cards/decks.csv"));
}

// The names of the decks to choose from, or what is wrong with the spreadsheets.
function rpcDecks(ctx, logger, nk, payload) {
  try {
    return JSON.stringify({ decks: Object.keys(readDecks(nk)), problem: "" });
  } catch (error) {
    return JSON.stringify({ decks: [], problem: error.message });
  }
}

function matchmakerMatched(ctx, logger, nk, matched) {
  return nk.matchCreate("dreamworld", {
    seats: matched.map(function (entry) {
      return { user: entry.presence.userId, name: entry.presence.username, deck: entry.properties.deck };
    }),
  });
}

// Between calls Nakama turns a match's state into its own kind of objects, where
// removing items from lists and comparing cards silently fail. So the match is kept as text.
function pack(match) {
  return { json: JSON.stringify(match) };
}

function unpack(state) {
  return JSON.parse(state.json);
}

function matchInit(ctx, logger, nk, params) {
  const state = {
    users: params.seats.map(function (seat) { return seat.user; }),
    presences: [null, null],
    game: null,
    problem: "", // Why this match can't be played.
    history: [],
  };
  try {
    const decks = readDecks(nk);
    state.game = newGame(params.seats.map(function (seat) {
      return { name: seat.name, deck: decks[seat.deck] || decks[Object.keys(decks)[0]] };
    }));
    flushEvents(state);
  } catch (error) {
    state.problem = error.message;
  }
  return { state: pack(state), tickRate: TICKS_PER_SECOND, label: "" };
}

function matchJoinAttempt(ctx, logger, nk, dispatcher, tick, state, presence, metadata) {
  const match = unpack(state);
  const seat = match.users.indexOf(presence.userId);
  return { state: state, accept: seat >= 0 && !match.presences[seat] };
}

function matchJoin(ctx, logger, nk, dispatcher, tick, packed, presences) {
  const state = unpack(packed);
  presences.forEach(function (presence) {
    state.presences[state.users.indexOf(presence.userId)] = presence;
  });
  return { state: pack(state) };
}

// Leaving, or losing the connection, loses the game.
function matchLeave(ctx, logger, nk, dispatcher, tick, packed, presences) {
  const state = unpack(packed);
  presences.forEach(function (presence) {
    const seat = state.users.indexOf(presence.userId);
    state.presences[seat] = null;
    if (state.game && state.game.phase !== "over") {
      say(state.game, presence.username + " left the match.");
      endGame(state.game, 1 - seat);
    }
  });
  if (!state.presences[0] && !state.presences[1]) return null;
  if (state.game) tellEveryone(dispatcher, state);
  return { state: pack(state) };
}

function matchLoop(ctx, logger, nk, dispatcher, tick, packed, messages) {
  if (messages.length === 0 && tick <= JOIN_TIMEOUT_TICKS) return { state: packed };
  const state = unpack(packed);
  const present = state.presences.filter(function (presence) { return presence; }).length;
  if (present === 0 && tick > JOIN_TIMEOUT_TICKS) return null;

  messages.forEach(function (message) {
    const seat = state.users.indexOf(message.sender.userId);
    let request;
    try {
      request = JSON.parse(nk.binaryToString(message.data));
    } catch (error) {
      return;
    }
    if (!request || typeof request !== "object") return;
    if (state.problem) {
      send(dispatcher, state, seat, "problem", { text: state.problem });
    } else if (request.kind === "ready") {
      // The player's table is on screen: send everything so far.
      send(dispatcher, state, seat, "start", { view: viewFor(state.game, seat), events: state.history });
    } else {
      const refusal = act(state.game, seat, request.kind, request.data || {});
      if (refusal) send(dispatcher, state, seat, "refused", { text: refusal });
      else tellEveryone(dispatcher, state);
    }
  });
  return { state: pack(state) };
}

// Takes the new events, keeping their text for players whose table isn't on screen yet.
function flushEvents(state) {
  const events = state.game.events;
  state.game.events = [];
  events.forEach(function (event) { state.history.push({ text: event.text }); });
  return events;
}

function tellEveryone(dispatcher, state) {
  const events = flushEvents(state);
  [0, 1].forEach(function (seat) {
    send(dispatcher, state, seat, "state", { view: viewFor(state.game, seat), events: events });
  });
}

function send(dispatcher, state, seat, kind, data) {
  const presence = state.presences[seat];
  if (presence) dispatcher.broadcastMessage(MESSAGE, JSON.stringify({ kind: kind, data: data }), [presence], null, true);
}

function matchTerminate(ctx, logger, nk, dispatcher, tick, state, graceSeconds) {
  return { state: state };
}

function matchSignal(ctx, logger, nk, dispatcher, tick, state, data) {
  return { state: state };
}
