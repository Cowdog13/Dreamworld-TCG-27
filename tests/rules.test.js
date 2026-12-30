// Checks the rules without a server or Godot: node --test tests/rules.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
vm.runInThisContext(read("server/rules/dreamworld.js"));
const cardsCsv = read("cards/cards.csv");
const decksCsv = read("cards/decks.csv");
const decks = loadDecks(cardsCsv, decksCsv);
const names = Object.keys(decks);

function shape(name, stats) {
  return { id: 0, name, faction: "Mercenary", cost: 0, dedication: 0, legendary: false,
    initiative: 1, backlash: 1, attack: 1, defense: 1, max_defense: stats.defense || 1, ...stats };
}

/** A game at the start of turn 1's placement, where the player with priority is seat 0. */
function started(a = names[0], b = names[1]) {
  const game = newGame([{ name: "ann", deck: decks[a] }, { name: "ben", deck: decks[b] }]);
  assert.equal(act(game, game.active, "choose_first", { first: game.active === 0 }), "");
  assert.equal(act(game, 0, "mulligan", { cards: [] }), "");
  assert.equal(act(game, 1, "mulligan", { cards: [] }), "");
  return game;
}

function endTurn(game) {
  const turn = game.turn;
  while (game.turn === turn && game.phase !== "over") {
    act(game, game.active, game.phase === "dreamplane" ? "dreamplane" : "end_placement", {});
  }
  while (game.phase === "dreamplane") act(game, game.active, "dreamplane", {});
}

test("setup: 50 Morale, 4 cards plus the first draw, energy from the Dreamseeker", () => {
  const game = started("Asylum");
  assert.equal(game.phase, "placement");
  assert.equal(game.turn, 1);
  for (const player of game.players) {
    assert.equal(player.morale, 50);
    assert.equal(player.hand.length, 5);
    assert.equal(player.stack.length, 1);
  }
  assert.equal(game.players[0].energy, 2); // Coastline's Mentality.
});

test("mulligan swaps the chosen cards and only happens once", () => {
  const game = newGame([{ name: "ann", deck: decks.Asylum }, { name: "ben", deck: decks.Havoc }]);
  act(game, game.active, "choose_first", { first: true });
  const before = game.players[0].hand.map((c) => c.id);
  act(game, 0, "mulligan", { cards: before.slice(0, 3) });
  const after = game.players[0].hand.map((c) => c.id);
  assert.equal(after.length, 4);
  assert.deepEqual(after.filter((id) => before.includes(id)), [before[3]]);
  assert.equal(game.players[0].deck.length, 26);
  assert.notEqual(act(game, 0, "mulligan", { cards: [] }), "");
});

test("energy matches the rulebook's page 6 example: 7, then 5", () => {
  const player = started().players[0];
  const plane = (name, mentality, tenacity) => ({ name, mentality, tenacity, faction: "Havoc", dedication: 1 });
  player.stack = [plane("Shelter Field", 2, 3), plane("Slums", 4, 1)];
  gainEnergy(player);
  assert.equal(player.energy, 7);
  player.stack.push(plane("Broadcast Center", 1, 2));
  gainEnergy(player);
  assert.equal(player.energy, 5);
});

test("combat matches the rulebook's sample play, leaving out its effects", () => {
  const game = started();
  const [p1, p2] = game.players;
  p1.board[0][1] = shape("Spinner", { initiative: 2, attack: 6, defense: 5, backlash: 4 });
  p1.board[0][2] = shape("Sheriff", { initiative: 4, attack: 10, defense: 10, backlash: 6 });
  p1.board[1][0] = shape("Wish Granter", { initiative: 3, attack: 3, defense: 3, backlash: 3 });
  p2.board[0][1] = shape("Contender", { initiative: 4, attack: 5, defense: 9, backlash: 2 });
  p2.board[0][2] = shape("Entrencher", { initiative: 4, attack: 0, defense: 20, backlash: 7 });
  p2.board[1][0] = shape("Wolfy", { initiative: 3, attack: 5, defense: 10, backlash: 6 });
  p2.board[1][2] = shape("Scavenger", { initiative: 1, attack: 4, defense: 4, backlash: 4 });
  combat(game);
  assert.equal(p1.board[0][2].defense, 6); // Scavenger attacks through Entrencher.
  assert.equal(p2.board[0][1].defense, 3); // Spinner hits Contender.
  assert.equal(p1.board[1][0], null); // Wolfy and Wish Granter hit each other.
  assert.equal(p2.board[1][0].defense, 7);
  assert.equal(p1.board[0][1], null); // Contender kills Spinner.
  assert.equal(p2.board[0][2].defense, 10); // No Branch, so Sheriff hits the front row.
  assert.equal(p1.morale, 50 - 3 - 4);
  assert.equal(p2.morale, 50);
  assert.deepEqual(p1.discard.map((c) => c.name).sort(), ["Spinner", "Wish Granter"]);
});

test("dead front row lets a later initiative reach the back row, then Morale", () => {
  const game = started();
  const [p1, p2] = game.players;
  p1.board[0][0] = shape("One", { initiative: 1, attack: 5, defense: 9 });
  p1.board[1][0] = shape("Two", { initiative: 2, attack: 5, defense: 9 });
  p1.board[1][3] = shape("Three", { initiative: 3, attack: 7, defense: 9 });
  p2.board[0][0] = shape("Front", { initiative: 4, defense: 2, backlash: 2 });
  p2.board[1][0] = shape("Back", { initiative: 4, defense: 5, backlash: 3 });
  combat(game);
  assert.deepEqual(p2.board[0].concat(p2.board[1]).filter(Boolean), []);
  assert.equal(p2.morale, 50 - 2 - 3 - 7);
});

test("placing needs energy, dedication and an empty space, and uses up energy", () => {
  const game = started("Asylum");
  const player = game.players[0];
  player.hand = [shape("Dear", { id: 101, cost: 3 }), shape("Foreign", { id: 102, faction: "Havoc", dedication: 1 }),
    shape("Loyal", { id: 103, faction: "Asylum", dedication: 1, cost: 2 }), shape("Free", { id: 104 })];
  const place = (card, row, column) => act(game, 0, "play", { card, row, column });
  assert.match(place(101, 0, 0), /energy/);
  assert.match(place(102, 0, 0), /dedication/);
  assert.equal(place(103, 0, 0), "");
  assert.equal(player.energy, 0);
  assert.match(place(104, 0, 0), /taken/);
  assert.match(place(104, 2, 0), /space/);
  assert.match(place(104, 0, 9), /space/);
  assert.match(place(104, "__proto__", "length"), /space/);
  assert.match(place(999, 0, 1), /hand/);
  assert.match(act(game, 1, "play", { card: 1, row: 0, column: 0 }), /Wait/);
});

test("only one Legendary each turn, counting a Dreamplane flipped that turn", () => {
  const game = started();
  const player = game.players[0];
  player.hand = [1, 2].map((id) => shape("L" + id, { id, legendary: true }));
  assert.equal(act(game, 0, "play", { card: 1, row: 0, column: 0 }), "");
  assert.match(act(game, 0, "play", { card: 2, row: 0, column: 1 }), /Legendary/);
  player.played_legendary = false;
  player.stack[0].legendary = true;
  assert.match(act(game, 0, "play", { card: 2, row: 0, column: 1 }), /Legendary/);
});

test("priority alternates, and a Dreamplane can be passed once", () => {
  const game = started();
  act(game, 0, "end_placement", {});
  act(game, 1, "end_placement", {});
  assert.equal(game.turn, 2);
  assert.equal(game.phase, "dreamplane");
  assert.equal(game.active, 1);
  assert.equal(act(game, 1, "dreamplane", { pass: true }), "");
  assert.equal(game.players[1].plane_discard.length, 1);
  assert.equal(game.players[1].stack.length, 2);
  assert.equal(game.players[1].planes.length, 8);
  assert.equal(game.active, 0);
  assert.notEqual(act(game, 1, "dreamplane", { pass: true }), "");
  act(game, 0, "dreamplane", { pass: false });
  assert.equal(game.phase, "placement");
  assert.equal(game.active, 1);
});

test("an empty Dreamplane deck reuses the bottom card, starting with the Base", () => {
  const game = started();
  const player = game.players[0];
  const base = player.stack[0].name;
  for (let i = 0; i < 10; i++) endTurn(game);
  assert.equal(game.turn, 11);
  assert.equal(player.planes.length, 0);
  assert.equal(player.stack[0].name, base);
  endTurn(game);
  assert.equal(player.stack.length, 11);
  assert.equal(player.stack[10].name, base);
  assert.equal(game.phase, "placement"); // Neither player can pass their Base.
});

test("a reused Dreamplane can be passed once, but the Base can't", () => {
  const game = started();
  const player = game.players[0];
  for (let i = 0; i < 12; i++) endTurn(game); // Turn 13: the Base went by on turn 12.
  assert.equal(player.stack.length, 11);
  act(game, 0, "end_placement", {});
  act(game, 1, "end_placement", {});
  if (game.active === 1) act(game, 1, "dreamplane", {});
  assert.equal(game.phase, "dreamplane");
  assert.equal(game.active, 0);
  const passed = player.stack[10].id;
  const next = player.stack[0].id;
  assert.equal(act(game, 0, "dreamplane", { pass: true }), "");
  assert.equal(player.plane_discard[0].id, passed);
  assert.equal(player.stack[9].id, next);
  assert.notEqual(act(game, 0, "dreamplane", { pass: true }), "");

  player.stack = [{ ...player.stack.find((c) => c.type === "Base") }];
  flipDreamplane(game, player);
  assert.equal(player.stack.length, 1);
  assert.equal(player.can_pass, false);
});

test("drawing from an empty deck costs 3 Morale for each missing card", () => {
  const game = started();
  const player = game.players[0];
  player.deck = player.deck.slice(0, 1);
  draw(game, player, 1);
  assert.equal(player.morale, 50);
  draw(game, player, 1);
  assert.equal(player.morale, 47);
  draw(game, player, 2);
  assert.equal(player.morale, 41);
});

test("a Dreamplane gives the dedication written in the spreadsheet", () => {
  const edited = cardsCsv.replace(/^(Deserted Island,Dreamplane,Asylum,None,No),1,/m, "$1,3,");
  assert.notEqual(edited, cardsCsv);
  const player = started().players[0];
  player.stack = [loadDecks(edited, decksCsv).Asylum.Dreamplane.find((c) => c.name === "Deserted Island")];
  assert.equal(dedication(player, "Asylum"), 3);
});

test("the higher Morale wins at the end of a turn, and a tie plays on", () => {
  const game = started();
  game.players[0].morale = game.players[1].morale = -3;
  assert.equal(checkWinner(game, true), false);
  game.players[1].morale = -4;
  assert.equal(checkWinner(game, false), true);
  assert.equal(game.winner, 0);
  const rich = started();
  rich.players[1].morale = 100;
  assert.equal(checkWinner(rich, false), false); // Only at the end of a turn.
  assert.equal(checkWinner(rich, true), true);
  assert.equal(rich.winner, 1);
});

test("a player never sees the opponent's hand or either deck", () => {
  const game = started();
  game.players[1].hand[0].name = "SECRET";
  game.players[1].deck[0].name = "SECRET";
  game.players[0].deck[0].name = "SECRET";
  game.players[0].planes[0].name = "SECRET";
  assert.doesNotMatch(JSON.stringify(viewFor(game, 0)), /SECRET/);
});

test("editing a value in the spreadsheet changes the card", () => {
  const edited = "\uFEFF" + cardsCsv.replace(/^Duke,.*$/m, '"Duke",Dreamshape,Asylum,Void,No,1,1,2,3,44,8,,,None,,').replace(/\n/g, "\r\n");
  const duke = loadDecks(edited, decksCsv).Asylum.Dreamshape.find((c) => c.name === "Duke");
  assert.equal(duke.attack, 44);
  assert.equal(duke.initiative, 2);
});

test("mistakes in the spreadsheets are explained", () => {
  const broken = (cards, list, message) => assert.throws(() => loadDecks(cards, list), message);
  broken(cardsCsv.replace(/^Duke,.*$/m, "Duke,Dreamshape,Asylum,Void,No,1,five,3,3,4,8,,,None,,"), decksCsv, /Duke.*Cost column, not "five"/);
  broken(cardsCsv.replace(/^Duke,.*$/m, "Duke,Dreamshape,Asylum,Void,No,1,5,3,3,4,8,,,Bash,,"), decksCsv, /Duke.*effect/);
  broken(cardsCsv.replace("Backlash", "Backlsh"), decksCsv, /"Backlash" column/);
  broken(cardsCsv, decksCsv.replace("Asylum,Dreamshape,Duke,3", "Asylum,Dreamshape,Duke,2"), /29 Dreamshape/);
  broken(cardsCsv, decksCsv.replace("Asylum,Dreamshape,Duke,3", "Asylum,Dreamshape,Duke,4"), /4 copies/);
  broken(cardsCsv, decksCsv.replace("Dreamshape,Duke", "Dreamshape,Dook"), /Dook.*not in cards/);
});

test("random games between all decks finish and never lose a card", () => {
  const turns = [];
  for (let n = 0; n < 500; n++) {
    const game = newGame([0, 1].map((s) => ({ name: "p" + s, deck: decks[names[(n + s * (1 + n % 4)) % names.length]] })));
    for (let steps = 0; game.phase !== "over"; steps++) {
      assert.ok(steps < 5000, "game did not finish");
      const seat = game.phase === "mulligan" ? (game.players[0].ready ? 1 : 0) : game.active;
      const player = game.players[seat];
      const coin = Math.random() < 0.5;
      let error;
      if (game.phase === "choose_first") error = act(game, seat, "choose_first", { first: coin });
      else if (game.phase === "mulligan") error = act(game, seat, "mulligan", { cards: player.hand.filter(() => coin).map((c) => c.id) });
      else if (game.phase === "dreamplane") error = act(game, seat, "dreamplane", { pass: coin });
      else {
        const card = player.hand.find((c) => whyNot(player, c) === "");
        const spaces = [0, 1].flatMap((row) => [0, 1, 2, 3].map((column) => ({ row, column }))).filter((s) => !player.board[s.row][s.column]);
        const space = spaces[Math.floor(Math.random() * spaces.length)];
        error = card && space ? act(game, seat, "play", { card: card.id, ...space }) : act(game, seat, "end_placement", {});
      }
      assert.equal(error, "");
      for (const p of game.players) {
        const shapes = p.deck.length + p.hand.length + p.discard.length + p.board.flat().filter(Boolean).length;
        assert.equal(shapes, 30);
        assert.equal(p.planes.length + p.plane_discard.length + p.stack.length, 11);
        assert.ok(p.energy >= 0);
        assert.ok(p.board.flat().every((c) => !c || c.defense > 0));
      }
    }
    assert.ok(game.players[game.winner].morale > game.players[1 - game.winner].morale);
    turns.push(game.turn);
  }
  turns.sort((a, b) => a - b);
  console.log("turns per game: shortest %d, middle %d, longest %d", turns[0], turns[250], turns[499]);
});
