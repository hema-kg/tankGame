# Tank Frontier

Tank Frontier is a fast-paced browser tank combat game built with React and Vite.
Destroy enemy tanks, survive escalating waves, and choose a difficulty level that
fits your skill.

## Features

- Three difficulty levels: Easy, Normal, and Hard
- Increasing enemy count and armored enemies across waves
- Enemy movement and firing AI
- Score, wave, enemy count, and armor HUD
- Procedural combat sound effects with a sound toggle
- Keyboard and touch controls
- Responsive layout for desktop and mobile
- Pause and game-over screens

## Controls

| Action | Keyboard | Touch |
| --- | --- | --- |
| Move | `W`, `A`, `S`, `D` or arrow keys | Direction pad |
| Fire | `Space` | `FIRE` button |
| Pause / resume | `Esc` | - |

## Difficulty Levels

| Level | Starting enemies | Lives | Combat |
| --- | ---: | ---: | --- |
| Easy | 2 | 5 | Slower enemies, weaker shots, and rare armored units |
| Normal | 4 | 3 | Balanced enemy movement, firing, and armor |
| Hard | 6 | 2 | Faster enemies, rapid firing, stronger shots, and frequent armored units |

Enemy count increases with each wave. Hard mode can reach up to 12 enemies in a
wave, while Easy mode caps at 6.

## Run Locally

Requirements:

- Node.js 18 or newer
- npm

From the project root:

```bash
cd client
npm install
npm run dev
```

Open the local URL shown by Vite in your terminal.

## Production Build

```bash
cd client
npm run build
npm run preview
```

The production files are generated in `client/dist`.

## GitHub Pages

The repository includes a GitHub Actions workflow that builds the client and
deploys it to GitHub Pages on every push to `main`.

After pushing the workflow, open the repository's **Settings → Pages** and
choose **GitHub Actions** as the source if it is not already selected. The game
will be available at:

`https://hema-kg.github.io/tankGame/`

## Project Structure

```text
tankGame/
├── client/
│   ├── public/
│   │   └── tanker.svg
│   ├── src/
│   │   ├── App.jsx
│   │   ├── App.css
│   │   └── main.jsx
│   ├── index.html
│   └── package.json
├── server/
│   └── app.js
└── README.md
```

The current game is a client-side React application. The `server` directory is
not required to play the game.
