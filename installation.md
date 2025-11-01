# Teleprompter Installation Guide

## Prerequisites

### Hardware Requirements

To use this Chrome extension with built-in AI capabilities, ensure your system meets the following requirements:

- **Operating System**: Windows 10 or 11; macOS 13+ (Ventura and onwards); Linux; or ChromeOS (from Platform 16389.0.0 and onwards) on Chromebook Plus devices.
- **Storage**: At least 22 GB of free space on the volume that contains your Chrome profile.
- **GPU or CPU**:
  - GPU: Strictly more than 4 GB of VRAM.
  - CPU: 16 GB of RAM or more and 4 CPU cores or more.
- **Network**: Unlimited data or an unmetered connection.

Note: If available storage falls below 10 GB after model download, the model may be removed and redownloaded when requirements are met again.

### Software Requirements

- Chrome browser (version 138 or later recommended for Prompt API support)
- The extension uses Chrome's built-in Prompt API with Gemini Nano model

## Enabling Built-in AI Features

1. Open Chrome and navigate to `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input`
2. Set the flag to **Enabled**
3. Click **Relaunch** to restart Chrome

## Loading the Extension

### Option 1: Load from Source (Development)

1. Clone or download this repository
2. Open Chrome and go to `chrome://extensions/`
3. Enable **Developer mode** (toggle in top right)
4. Click **Load unpacked**
5. Select the `dist` folder from this project
6. The extension should now appear in your extensions list

### Option 2: Install from Releases

1. Go to the [Releases](https://github.com/abhiramdotdev/prompter/releases) page
2. Download the latest `dist.zip` file
3. Extract the zip file to a folder
4. Follow steps 2-5 from Option 1 above, selecting the extracted folder

## Troubleshooting

- If the model doesn't download, ensure you have sufficient storage and restart Chrome
- For localhost development, the APIs are available without additional setup
- Check `chrome://extensions/` for any errors in the extension
