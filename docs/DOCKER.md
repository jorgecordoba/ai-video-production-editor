# The app in Docker

The whole studio in one container: the page, the server, FFmpeg (and ffprobe), and a Chromium that prints the storyboard PDF. It is for
this computer only: the port is published on `127.0.0.1`.

## Start

Next to `docker-compose.yml`, write a file named `.env` with the folder of your projects, as **this computer** names it. Each project is a folder in it:

    STUDIO_HOST_PROJECTS_ROOT='D:\Films'

On Linux and macOS, `STUDIO_HOST_PROJECTS_ROOT=/home/ann/Films`. Then:

    docker compose up

The log prints an address that works once and opens the session of that browser. For another one, from another terminal in that folder:

    docker compose kill -s USR2 studio
    docker compose logs --tail 3 studio

`docker compose down` stops it. Settings and keys stay in the volume `data` until `docker compose down --volumes`.

After an update of the code: `docker compose up --build`. Now and then, for the security updates of Chromium and the system: `docker compose build --pull --no-cache`.

More for that file:

| Variable | For |
| --- | --- |
| `STUDIO_PORT` | Another port than 4310. |
| `STUDIO_PROJECTS` | Seldom needed: where Docker finds the same folder, only when Docker names the folder in another way than the editor does. In WSL: `STUDIO_PROJECTS=/mnt/d/Films`, next to the `D:\Films` above. |
| `STUDIO_UID`, `STUDIO_GID` | Linux: who owns the files it writes, 1000 by default. Yours: `id -u`, `id -g`. |

## DaVinci Resolve

In the container your projects are at `/projects`. The `.fcpxml` and `.otio` files of Export name the media as this computer does
(`D:\Films\My film\media\…`), so Resolve on this computer links them without asking. "Project folder there" is for a third computer.
A file outside the project folder but inside `STUDIO_HOST_PROJECTS_ROOT` is named in the same way. The app cannot open a folder of this
computer from in there: Export says where the file is.

## API keys

Add them in Settings. They stay in the volume `data`, in a file only the user of the container can read, and the page never gets them back.
Or give them at the start as secrets, with a `docker-compose.override.yml` that is not in git:

    services:
      studio:
        environment:
          STUDIO_FAL_API_KEY_FILE: /run/secrets/fal
        secrets: [fal]
    secrets:
      fal:
        file: ./fal.key

The other names are in [server/README.md](../server/README.md).

## Settings of the old desktop app

Settings → Startup → **Settings of the desktop app** brings its preferences, presets and keys, when you ask for it. The container only sees them if
you give it that folder, for reading:

    services:
      studio:
        environment:
          STUDIO_DESKTOP_DATA: /desktop
        volumes:
          - type: bind
            # Windows. On macOS and Linux write the whole path instead:
            #   /Users/ann/Library/Application Support/ai-video-studio/Local Storage/leveldb
            #   /home/ann/.config/ai-video-studio/Local Storage/leveldb
            source: ${APPDATA}/ai-video-studio/Local Storage/leveldb
            target: /desktop/Local Storage/leveldb
            read_only: true

Take that out again afterwards: it holds your keys. Recent projects outside `STUDIO_HOST_PROJECTS_ROOT` are not brought, as the container cannot open them.

## What is different

- **Local AI** (Ollama, ComfyUI, LM Studio) runs outside the container: use `http://host.docker.internal:11434` instead of `127.0.0.1`, and if that program refuses, let it listen on the address of Docker's network too (`docker network inspect bridge`), not on `0.0.0.0`: they have no password, and your whole network could use them. Without local AI, `extra_hosts` can be taken out of `docker-compose.yml`.
- **Agents of this computer** (Claude Code, Codex, Antigravity) are off: they are not in there. For them, use `npm start`.
- The storyboard PDF is printed by a Chromium without its own sandbox, which it cannot make in a container without more rights. Its page has no scripts, no SVG pictures, and reaches no address, and the container has no capabilities. Still, a picture made to attack Chromium would run as the user of the container, which can read its keys and projects: open only projects you trust, and keep the image up to date.
- `STUDIO_LISTEN=0.0.0.0` is needed inside the container, and refused outside one. Publish the port on `127.0.0.1` only: the start address goes over plain http.

`tests/docker/smoke.mjs` checks the image in CI: the page, `.fcpxml` and `.otio` with paths of the host, an MP4 and a PDF.
