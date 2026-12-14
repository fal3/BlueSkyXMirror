# Setting Up xurl for BlueSkyXMirror

[`xurl`](https://github.com/xdevplatform/xurl) is the official X API CLI tool used to post to X (Twitter). This guide walks through the complete setup.

## 1. Install xurl

```bash
# macOS (Homebrew)
brew install --cask xdevplatform/tap/xurl

# Linux (x86_64, pinned v1.3.4 + SHA-256 verified; see releases for arm64)
curl -fsSL -o /tmp/xurl.tar.gz https://github.com/xdevplatform/xurl/releases/download/v1.3.4/xurl_Linux_x86_64.tar.gz
echo "930b93e49d46664b8720fbdab3d16705641ba8c0c232b2f72b739ce635f57e43  /tmp/xurl.tar.gz" | sha256sum -c -
sudo tar -xzf /tmp/xurl.tar.gz -C /usr/local/bin xurl
rm -f /tmp/xurl.tar.gz

# Or via Go (pinned version)
go install github.com/xdevplatform/xurl@v1.3.4

# Verify
xurl version
```

## 2. Create an X Developer App

1. Go to the [X Developer Console](https://console.x.com)
2. Sign up for a developer account if you don't have one
3. Create a new App (and move it into the **Pay-per-use** package + **Production** environment if prompted so API requests don't fail with `client-not-enrolled`)
4. **Important:** Set the app permissions to **Read and Write**
5. Under **User authentication settings**:
   - Type: **Web App, Automated App or Bot**
   - Callback URI / Redirect URL: `http://localhost:8080/callback` (`xurl`'s default; or choose another port such as `http://localhost:8739/callback` and pass `--redirect-uri`)
   - Website URL: anything (e.g., your GitHub profile)
6. Copy your **Client ID** and **Client Secret**

## 3. Register and Authorize the App with xurl

Credentials and tokens are stored in `~/.xurl/auth.yml`:

```bash
# 1. Register your X app credentials with xurl
xurl auth apps add my-mirror --client-id YOUR_CLIENT_ID --client-secret YOUR_CLIENT_SECRET

# 2. Complete the OAuth 2.0 flow in your browser
xurl auth oauth2 --app my-mirror

# On a headless remote server without a local browser, add --headless:
# xurl auth oauth2 --app my-mirror --headless
```

> **Note:** `xurl auth oauth2` temporarily listens on `localhost:8080` for the OAuth callback. Run it once before starting BlueSkyXMirror (which also defaults `HEALTH_PORT=8080`), or configure a custom `--redirect-uri`.

## 4. Check the account without publishing

Run [`xurl auth status`](https://github.com/xdevplatform/xurl/blob/v1.3.4/README.md#authentication-status) locally. Confirm the intended app and account. Keep this output private. It shows local authentication details and cannot confirm server-side write permission.

From an installed mirror checkout, `npm run demo` previews a synthetic thread without any X calls. A live test post or upload can incur charges.

## 5. Use in BlueSkyXMirror

Set `XURL_APP=my-mirror` in your `.env` file (or use the app name you chose in step 3).

## Troubleshooting

| Error | Cause | Fix |
|-------|-------|-----|
| `client-forbidden` / `client-not-enrolled` | X app not enrolled in an active package | In `console.x.com` → `Apps`, move the app to the **Pay-per-use** package and **Production** environment |
| `403 Forbidden` | App doesn't have write permission | Update app permissions to Read+Write in X Developer Console and re-run `xurl auth oauth2 --app my-mirror` |
| `429 Too Many Requests` | Rate limited | Confirmed rejections retry with backoff. [Reconcile uncertain sends](recovery.md) before retrying. |
| `No media_id in upload response` | Wrong upload category | Ensure `--category tweet_image` for images, `--category tweet_video` for videos |
| `xurl: command not found` | xurl not installed or `~/.local/bin` not on `PATH` | See install instructions above |
| `app not found` | Wrong app name | Check `xurl auth apps list` for available apps |
