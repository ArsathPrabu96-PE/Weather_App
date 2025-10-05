Live Weather App

This is a minimal client-side weather app that uses the OpenWeatherMap API to show the current weather for a city or the user's current location.

Files
- index.html — main page
- styles.css — small styles
- script.js — fetches data from OpenWeather and renders it

How to get an API key
1. Sign up at https://openweathermap.org/ and get a free API key from the dashboard.
2. When you first use the app it will prompt you to paste the API key; it will be saved to localStorage.

Live Weather App

This is a minimal client-side weather app that uses the OpenWeatherMap API to show the current weather for a city or the user's current location.

Files
- `index.html` — main page
- `styles.css` — small styles
- `script.js` — fetches data from OpenWeather and renders it

How to get an API key
1. Sign up at https://openweathermap.org/ and get a free API key from the dashboard.
2. When you first use the app it will prompt you to paste the API key; it will be saved to localStorage. You can update or clear it in Settings.

Usage
- Open `index.html` in your browser (double-click or serve from a local HTTP server).
- Enter a city name and click Search, or click "Use my location" to allow geolocation and show local weather.

Notes and next steps
- This is a simple demo — consider adding error retries, more robust caching, a nicer forecast UI, or unit tests.

New features in this version
- Settings modal: Click the gear button (bottom-right) to open Settings and paste/update your OpenWeather API key. You can also clear the key there.
- Forecast: A 5-day forecast is shown below the main result (data comes from OpenWeather's forecast endpoint).
- Caching: Recent API responses are cached in `localStorage` for 5 minutes to reduce requests and stay within free-tier limits.

Run a development server (recommended for geolocation)

- PowerShell helper (Windows): run the bundled script from the project folder:

	.\serve.ps1

	This will use Node's `server.js` if `node` is installed, otherwise it will fall back to Python's `http.server` if `python` is available.

- Node: if you have Node installed you can run:

	node server.js 8080

- Python: from the project folder you can run:

	python -m http.server 8000

Open the printed URL in your browser.

Troubleshooting
- If geolocation doesn't work, make sure you're serving the files over HTTP(S). Browsers disallow geolocation on `file://`.
- If you see API errors, verify your API key in Settings and that your OpenWeather account is active.

License
- Small demo for learning and prototyping. No license attached.

Security note
- This project no longer embeds an API key by default. `config.js` is blank. Use Settings to add your API key (it is stored in your browser's `localStorage`). Do NOT commit API keys to version control.

Hiding your API key before pushing
----------------------------------

If you want to avoid storing your OpenWeather API key in the browser or committing it to git, use the included lightweight proxy server which keeps the key on the server-side.

1. Copy `.env.example` to `.env` and add your key:

```powershell
copy .env.example .env
# edit .env and set OPENWEATHER_API_KEY
```

2. Start the proxy server which serves static files and proxies API calls to OpenWeather (the key stays on the server):

```powershell
#$env:OPENWEATHER_API_KEY = 'your_real_key_here'
#node server-proxy.js
```

3. Update client calls to use the relative `/api/weather` endpoint (the proxy will attach the key). Example: replace calls to `https://api.openweathermap.org/data/2.5/weather?...` with `/api/weather?...`.

Removing an exposed key
-----------------------
If you accidentally committed an API key:

1. Revoke the key on OpenWeather and create a new one.
2. Remove the sensitive file and purge history (use BFG or git filter-repo). Example with BFG:

```powershell
# remove the file from history
bfg --delete-files ".env"
# then follow BFG instructions to force-push cleaned history
```

CI / GitHub Actions
-------------------
In CI, add `OPENWEATHER_API_KEY` as a repository secret and run the proxy in workflows or call OpenWeather directly from the workflow using the secret — never print the key in logs.
