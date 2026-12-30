# Dreamworld

An online card game made with Godot 4.8. Two players create accounts, find each other
through matchmaking and play a full game with the cards that have no effects.

## Run it on your computer

You need [Godot 4.8](https://godotengine.org/download) (the standard version) and
[Docker Desktop](https://www.docker.com/products/docker-desktop/).

1. Start the server from this folder. The first start downloads it. Run the same command
   again whenever you get a new version of the project.

       docker compose -f server/docker-compose.yml up -d --force-recreate

2. Open `project.godot` in Godot.
3. To get two players, choose **Debug > Customize Run Instances**, turn on
   **Enable Multiple Instances** and set the count to 2.
4. Press **F5**. In each window, create a different account (any email-shaped text
   works, such as `ann@example.com`), pick a deck, then press **Find match** in both.

Stop the server with `docker compose -f server/docker-compose.yml down`. Accounts are
kept; add `-v` to that command to erase them.

To play from a second computer on the same network, start the game there with
`-- --server=<address of the computer running the server>`.

Accounts can be viewed in Nakama's admin console at http://localhost:7351
(user `admin`, password `password`).

## Change the cards

Open these in Excel, Google Sheets or a text editor, and save them as **CSV (comma
separated)** with the same names and columns:

- `cards/cards.csv` has one row per card, with the columns of the original card list.
  `Damage` is the Dreamshape's Attack. For a Dreamplane, `Mentality` is the energy it
  gives on the turn it is flipped and `Tenacity` the energy on every turn after.
  `Dedication` is what a Dreamshape needs, and what a Dreamplane or Base gives.
- `cards/decks.csv` lists the decks: one Base, 10 Dreamplanes (up to 2 copies of each)
  and 30 Dreamshapes (up to 3 copies of each). A new name in the `Deck` column makes a
  new deck.

Changes count from the next match, with no restart. If something in a spreadsheet is
wrong, the lobby says which card and column to fix.

## How the rules stand

The rules follow Rulebook Version 4. Not built yet: card effects and keywords, Warps,
Distorts, Attachments and Landmarks. Action windows and choosing targets are skipped
because nothing can use them yet. Bases give energy and dedication, but their effects do
nothing. Leaving a match, or losing the connection, loses it.

Where the rulebook leaves room, Sean decided:

- Unspent energy is lost at the end of the turn.
- Having to draw from an empty main deck costs 3 Morale. There is no hand limit.
- Having 100 Morale or more at the end of a turn wins.
- Once the Dreamplane deck is empty, the oldest card in play is flipped each turn. It can
  be passed to the discard like any other, except the Base, which can never be passed.

Still a guess:

- A Dreamplane gives the same dedication on the turn it is flipped as on later turns.
- A Legendary Dreamplane blocks other Legendaries only on the turn it is on top.

## What is where

| Folder | Contents |
| --- | --- |
| `net/net.gd` | The only script that talks to the server: accounts, matchmaking, messages |
| `cards/` | The spreadsheets of cards and decks |
| `server/rules/dreamworld.js` | The rules, which the server runs |
| `ui/` | The sign-in, lobby and match screens |
| `server/` | The Nakama game server and its database, for local use |
| `tests/` | `GODOT=/path/to/godot tests/two_players.sh` plays both sides automatically. `node --test tests/rules.test.js` checks the rules alone |
| `addons/` | Nakama's Godot client, version 3.4.0, unmodified |

## Before this goes online

- The server keys and passwords are development defaults. Replace all of them.
- Use HTTPS (`dreamworld/server/scheme` in the project settings), since players send passwords.
- Emails are not verified and there is no password reset yet.
