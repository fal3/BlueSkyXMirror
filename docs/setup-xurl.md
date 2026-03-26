# Setting Up xurl for BlueSkyXMirror

`xurl` is the CLI tool used to post to X (Twitter). This guide walks through the complete setup.

## 1. Install xurl

```bash
# macOS (Homebrew)
brew install xurl-cli/tap/xurl

# Linux (from releases)
curl -fsSL https://github.com/xurl-cli/xurl/releases/latest/download/xurl-linux-amd64 -o /usr/local/bin/xurl
chmod +x /usr/local/bin/xurl

# Verify
xurl --version
```

## 2. Create an X Developer App

1. Go to https://developer.x.com/en/portal/dashboard
2. Sign up for a developer account if you don't have one
3. Create a new Project and App
4. **Important:** Set the app permissions to **Read and Write**
5. Under "User authentication settings":
   - Type: **Web App**
   - Callback URL: `http://localhost:8739/callback` (xurl's default)
   - Website URL: anything (e.g., your GitHub profile)
6. Copy your **Client ID** and **Client Secret**

### Free Tier Limitations

The X API Free tier allows:
- **1,500 tweets per month** (posting)
- **50 tweets per 24 hours** (per-user cap)
- **Media uploads** are supported
- No read access (that's fine — we don't need it)

For most mirror bots, this is sufficient. If the source account posts more than ~50/day, consider the Basic tier ($100/month, 3,000 tweets/month).

## 3. Register the App with xurl

```bash
# Add your X app credentials to xurl
xurl auth apps add my-mirror

# Follow the interactive prompts:
# - Enter Client ID
# - Enter Client Secret
# - A browser window opens for OAuth authorization
# - Authorize the app
# - Done!
```

## 4. Verify It Works

```bash
# Test posting (delete the test tweet after)
xurl post "test from xurl" --app my-mirror

# Test media upload
xurl media upload /path/to/image.jpg --category tweet_image --media-type image/jpeg --app my-mirror
```

## 5. Use in BlueSkyXMirror

Set `XURL_APP=my-mirror` in your `.env` file (or use the name you chose in step 3).

## Troubleshooting

| Error | Cause | Fix |
|-------|-------|-----|
| `403 Forbidden` | App doesn't have write permission | Regenerate app with Read+Write in X Developer Portal |
| `429 Too Many Requests` | Rate limited | Wait and retry (bot handles this automatically) |
| `No media_id in upload response` | Wrong upload category | Ensure `--category tweet_image` for images, `--category tweet_video` for videos |
| `xurl: command not found` | xurl not installed | See install instructions above |
| `app not found` | Wrong app name | Check `xurl auth apps list` for available apps |
