# Apply Copilot setup (Windows PowerShell 5.1+, no other tools needed).
#  1. Builds dist\chrome (Chrome, Brave, Edge) and dist\firefox.
#  2. Asks which browser you use, opens its extensions page, copies the folder path.
#  3. Shows exactly what to click, then helps you make your profile with your own AI.
# Run it again after every "git pull" and click Reload on the extension.
# -Build only builds the folders, no questions (for scripts and CI).
# -Demo shows every screen without opening browsers, copying or waiting (for previews).
param([switch]$Build, [switch]$Demo)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch {}
$Root = Split-Path -Parent $PSScriptRoot
$Dist = Join-Path $Root 'dist'
$Parts = @('background', 'content', 'sidepanel', 'options', 'shared', 'icons')

# ---------- Look ----------
# Box characters are built from code points so this file stays plain ASCII (PS 5.1 safe).
$H = [string][char]0x2500; $V = [char]0x2502
$TL = [char]0x256D; $TR = [char]0x256E; $BL = [char]0x2570; $BR = [char]0x256F
$Dot = [char]0x2022; $Arrow = [char]0x203A
$W = 72

function Line([string]$text = '', $color = 'Gray') { Write-Host $text -ForegroundColor $color }

function Header {
  Line ''
  Line ("  $TL" + ($H * ($W - 2)) + "$TR") DarkCyan
  Write-Host "  $V  " -ForegroundColor DarkCyan -NoNewline
  Write-Host 'APPLY COPILOT' -ForegroundColor White -NoNewline
  Write-Host '  setup'.PadRight($W - 17) -ForegroundColor DarkGray -NoNewline
  Write-Host "$V" -ForegroundColor DarkCyan
  Write-Host "  $V  " -ForegroundColor DarkCyan -NoNewline
  Write-Host 'Fills job applications from your own profile. Never submits.'.PadRight($W - 4) -ForegroundColor Gray -NoNewline
  Write-Host "$V" -ForegroundColor DarkCyan
  Line ("  $BL" + ($H * ($W - 2)) + "$BR") DarkCyan
}

# STEP 2 OF 4  Install in Brave  ------------------------------
function Stage([int]$n, [int]$of, [string]$title) {
  Line ''
  Write-Host '  ' -NoNewline
  Write-Host " STEP $n OF $of " -ForegroundColor Black -BackgroundColor Cyan -NoNewline
  Write-Host "  $title  " -ForegroundColor White -NoNewline
  $rest = $W - 14 - $title.Length - ([string]$n).Length - ([string]$of).Length
  if ($rest -gt 0) { Write-Host ($H * $rest) -ForegroundColor DarkCyan } else { Write-Host '' }
  Line ''
}

# Fixed-width coloured tag, then the message.
function Tag([string]$kind, [string]$text) {
  $map = @{
    done = @('  DONE   ', 'Black', 'Green');  todo = @(' DO THIS ', 'Black', 'Yellow')
    note = @('  NOTE   ', 'White', 'DarkGray'); warn = @(' WARNING ', 'Black', 'DarkYellow')
    copy = @(' COPIED  ', 'Black', 'Cyan');   fail = @('  ERROR  ', 'White', 'DarkRed')
  }
  $t = $map[$kind]
  Write-Host '  ' -NoNewline
  Write-Host $t[0] -ForegroundColor $t[1] -BackgroundColor $t[2] -NoNewline
  Write-Host "  $text"
}

# Numbered action:   1  Turn on Developer mode
function Do-Step([int]$n, [string]$text, [string]$detail = '') {
  Write-Host ("    {0,2}  " -f $n) -ForegroundColor Yellow -NoNewline
  Write-Host $text -ForegroundColor White
  if ($detail) { Line "        $detail" DarkGray }
}

# Framed value to paste.
function Box([string]$label, [string]$value) {
  $inner = [Math]::Max($value.Length, $label.Length + 2) + 2
  Line ("        $TL$H $label " + ($H * [Math]::Max(0, $inner - $label.Length - 3)) + "$TR") DarkGray
  Write-Host "        $V " -ForegroundColor DarkGray -NoNewline
  Write-Host $value.PadRight($inner - 1) -ForegroundColor Cyan -NoNewline
  Write-Host "$V" -ForegroundColor DarkGray
  Line ("        $BL" + ($H * $inner) + "$BR") DarkGray
}

function Bullet([string]$text, $color = 'Gray') { Write-Host "        $Dot " -ForegroundColor DarkGray -NoNewline; Write-Host $text -ForegroundColor $color }

function Ask([string]$prompt) {
  Line ''
  Write-Host "  $Arrow " -ForegroundColor Cyan -NoNewline
  Write-Host $prompt -ForegroundColor White -NoNewline
  if ($Demo) { $a = $script:DemoAnswers[0]; $script:DemoAnswers = @($script:DemoAnswers | Select-Object -Skip 1); Write-Host " $a" -ForegroundColor Cyan; return $a }
  return Read-Host ' '
}
$script:DemoAnswers = @('n', '2', '', 'n')
if ($Demo) { function Start-Process { } ; function Set-Clipboard { } ; function Clear-Host { } }

# ---------- Resumes (optional) ----------
# Chosen files are remembered in config\resumes.local.json (gitignored, stays on this PC).
$ResumeList = Join-Path $Root 'config\resumes.local.json'
function Load-ResumePaths {
  if (-not (Test-Path $ResumeList)) { return @() }
  try { return @((Get-Content $ResumeList -Raw -Encoding UTF8 | ConvertFrom-Json).files | Where-Object { $_ -and (Test-Path $_) }) } catch { return @() }
}
function Save-ResumePaths($paths) {
  $json = ConvertTo-Json @{ files = @($paths) } -Depth 3
  [IO.File]::WriteAllText($ResumeList, $json, (New-Object Text.UTF8Encoding $false))
}
function Test-Resume($path) {
  $ext = [IO.Path]::GetExtension($path).ToLower()
  if ($ext -notin '.pdf', '.doc', '.docx') { return 'not a PDF, DOC or DOCX' }
  $len = (Get-Item $path).Length
  if ($len -gt 5MB) { return 'over 5 MB' }
  if ($ext -eq '.pdf') {
    $fs = [IO.File]::OpenRead($path); $b = New-Object byte[] 4; [void]$fs.Read($b, 0, 4); $fs.Close()
    if ([Text.Encoding]::ASCII.GetString($b) -ne '%PDF') { return 'not a real PDF' }
  }
  return ''
}
function Pick-Resumes($startDir) {
  Add-Type -AssemblyName System.Windows.Forms
  $d = New-Object System.Windows.Forms.OpenFileDialog
  $d.Title = 'Select ALL your resumes (hold Ctrl to pick several)'
  $d.Filter = 'Resumes (*.pdf;*.doc;*.docx)|*.pdf;*.doc;*.docx'
  $d.Multiselect = $true
  if ($startDir -and (Test-Path $startDir)) { $d.InitialDirectory = $startDir }
  if ($d.ShowDialog() -eq 'OK') { return @($d.FileNames) }
  return @()
}

# ---------- Build ----------
function Add-Resumes($out, $paths) {
  if (-not $paths.Count) { return }
  $dir = Join-Path $out 'resumes'
  New-Item -ItemType Directory -Path $dir | Out-Null
  $index = @()
  foreach ($p in $paths) {
    $name = [IO.Path]::GetFileName($p)
    Copy-Item $p (Join-Path $dir $name)
    $index += @{ file = $name; size = (Get-Item $p).Length; addedAt = [long]([DateTimeOffset]::Now.ToUnixTimeMilliseconds()) }
  }
  [IO.File]::WriteAllText((Join-Path $dir 'index.json'), (ConvertTo-Json @($index) -Depth 3), (New-Object Text.UTF8Encoding $false))
}

function Build-Target($name, $manifest) {
  $out = Join-Path $Dist $name
  if (Test-Path $out) { Remove-Item $out -Recurse -Force }
  New-Item -ItemType Directory -Path $out | Out-Null
  foreach ($p in $Parts) { Copy-Item (Join-Path $Root $p) (Join-Path $out $p) -Recurse }
  Copy-Item (Join-Path $Root $manifest) (Join-Path $out 'manifest.json')
  New-Item -ItemType Directory -Path (Join-Path $out 'config') | Out-Null
  Copy-Item (Join-Path $Root 'config\nim.local.example.json') (Join-Path $out 'config')
  $key = Join-Path $Root 'config\nim.local.json'
  if (Test-Path $key) { Copy-Item $key (Join-Path $out 'config') }  # your local key file, never committed
  return $out
}

function Build-All($resumePaths) {
  $script:chromeDir = Build-Target 'chrome' 'manifest.json'
  $script:firefoxDir = Build-Target 'firefox' 'manifest.firefox.json'
  Add-Resumes $script:chromeDir $resumePaths
  Add-Resumes $script:firefoxDir $resumePaths
  $firefoxDir = $script:firefoxDir
  # Zip for addons.mozilla.org. Built by hand: PS 5.1 Compress-Archive writes backslash paths, which Firefox rejects.
  $zip = Join-Path $Dist 'apply-copilot-firefox.zip'
  if (Test-Path $zip) { Remove-Item $zip -Force }
  Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
  $za = [System.IO.Compression.ZipFile]::Open($zip, 'Create')
  try {
    # Never put your key file or your resumes into the zip meant for addons.mozilla.org.
    Get-ChildItem $firefoxDir -Recurse -File | Where-Object { $_.Name -ne 'nim.local.json' -and $_.FullName -notlike (Join-Path $firefoxDir 'resumes\*') } | ForEach-Object {
      $rel = $_.FullName.Substring($firefoxDir.Length + 1).Replace('\', '/')
      [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($za, $_.FullName, $rel) | Out-Null
    }
  } finally { $za.Dispose() }
}

if ($Build) {
  Build-All (Load-ResumePaths)
  Line "Built $chromeDir and $firefoxDir ($(@(Load-ResumePaths).Count) resumes)"
  exit 0
}

Clear-Host
Header

# ---------- STEP 1: resumes (optional) ----------
Stage 1 5 'Your resumes (optional)'
Line '  Add every resume you use (AI/ML, data, voice ...). On each form the side panel' Gray
Line '  suggests one, says why, and attaches it only when you click Attach.' Gray
Line ''
$paths = @(Load-ResumePaths)
if ($paths.Count) {
  Tag done "Using $($paths.Count) resume$(if ($paths.Count -ne 1) { 's' }) from last time:"
  foreach ($p in $paths) { Bullet ([IO.Path]::GetFileName($p)) }
  $a = Ask 'Keep these? Enter = yes, c = choose again, n = none'
} else {
  $a = Ask 'Add your resumes now? Enter = yes, n = skip (you can add them in Settings later)'
}
if ($a -match '^[cC]' -or (-not $paths.Count -and $a -notmatch '^[nN]')) {
  Tag todo 'A file picker is open. Select ALL your resumes (hold Ctrl to pick several).'
  $start = if ($paths.Count) { Split-Path $paths[0] } else { [Environment]::GetFolderPath('MyDocuments') }
  $picked = if ($Demo) { @() } else { @(Pick-Resumes $start) }
  $ok = @()
  foreach ($p in $picked) {
    $why = Test-Resume $p
    if ($why) { Tag warn "Skipped $([IO.Path]::GetFileName($p)): $why" } else { $ok += $p }
  }
  $paths = $ok
  if (-not $paths.Count) { Tag note 'No resumes added. You can add them later in Settings > Resumes.' }
} elseif ($a -match '^[nN]') { $paths = @() }
if (-not $Demo) { Save-ResumePaths $paths }
if ($paths.Count) { Tag done "Added $($paths.Count) resume$(if ($paths.Count -ne 1) { 's' }). They stay on this PC; nothing is uploaded until you click Attach." }

# ---------- STEP 2: build ----------
Stage 2 5 'Build'
try { Build-All $paths } catch { Tag fail "Could not build the extension: $($_.Exception.Message)"; exit 1 }
Tag done 'Extension built from this folder.'
Bullet "Chrome, Brave, Edge   $chromeDir"
Bullet "Firefox               $firefoxDir"

# ---------- STEP 3: pick and install ----------
$browsers = @(
  @{ Name = 'Google Chrome'; Kind = 'chromium'; Page = 'chrome://extensions'; Paths = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe", "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe") },
  @{ Name = 'Brave'; Kind = 'chromium'; Page = 'brave://extensions'; Paths = @("$env:ProgramFiles\BraveSoftware\Brave-Browser\Application\brave.exe", "${env:ProgramFiles(x86)}\BraveSoftware\Brave-Browser\Application\brave.exe", "$env:LOCALAPPDATA\BraveSoftware\Brave-Browser\Application\brave.exe") },
  @{ Name = 'Microsoft Edge'; Kind = 'chromium'; Page = 'edge://extensions'; Paths = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") },
  @{ Name = 'Firefox'; Kind = 'firefox'; Page = 'about:debugging#/runtime/this-firefox'; Paths = @("$env:ProgramFiles\Mozilla Firefox\firefox.exe", "${env:ProgramFiles(x86)}\Mozilla Firefox\firefox.exe", "$env:ProgramFiles\Firefox Developer Edition\firefox.exe", "$env:ProgramFiles\Firefox Nightly\firefox.exe") }
)
$found = @()
foreach ($b in $browsers) { $exe = $b.Paths | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1; if ($exe) { $b.Exe = $exe; $found += $b } }

Stage 3 5 'Install in your browser'
if (-not $found.Count) { Tag fail 'No supported browser found. Install Chrome, Brave, Edge or Firefox, then run setup.bat again.'; exit 1 }
Line '  Which browser do you apply from?' White
Line ''
for ($i = 0; $i -lt $found.Count; $i++) {
  Write-Host ("    [{0}] " -f ($i + 1)) -ForegroundColor Cyan -NoNewline
  Write-Host $found[$i].Name -ForegroundColor White
}
do { $pick = Ask "Type a number (1-$($found.Count)) and press Enter" } until ($pick -match '^\d+$' -and [int]$pick -ge 1 -and [int]$pick -le $found.Count)
$b = $found[[int]$pick - 1]
Line ''

if ($b.Kind -eq 'chromium') {
  Set-Clipboard -Value $chromeDir
  Start-Process $b.Exe $b.Page
  Tag done "Opened $($b.Name) at $($b.Page)"
  Tag copy 'The extension folder path is on your clipboard.'
  Line ''
  Tag todo "Now, in $($b.Name):"
  Line ''
  Do-Step 1 'Turn on "Developer mode"' 'The switch at the top right of the page.'
  Do-Step 2 'Click "Load unpacked"'
  Do-Step 3 'Paste the folder into the picker''s address bar (Ctrl+V), press Enter, then "Select Folder"'
  Box 'folder' $chromeDir
  Do-Step 4 'Pin it' 'Puzzle-piece icon in the toolbar, then the pin next to Apply Copilot.'
  Do-Step 5 'Leave the Settings tab that opens by itself' 'You need it in step 4.'
  Line ''
  Tag note "If the page did not open, type $($b.Page) in the address bar."
} else {
  $mf = Join-Path $firefoxDir 'manifest.json'
  Set-Clipboard -Value $mf
  Start-Process $b.Exe $b.Page
  Tag done 'Opened Firefox at about:debugging'
  Tag copy 'The manifest file path is on your clipboard.'
  Line ''
  Tag todo 'Now, in Firefox:'
  Line ''
  Do-Step 1 'Click "Load Temporary Add-on..."'
  Do-Step 2 'Paste the path into the file name box (Ctrl+V) and press Enter'
  Box 'file' $mf
  Do-Step 3 'Allow it on job sites' 'Menu > Add-ons and themes > Apply Copilot > Permissions: switch them on. Settings also has an "Allow access" button.'
  Do-Step 4 'Pin it' 'Puzzle-piece icon > gear next to Apply Copilot > Pin to toolbar.'
  Do-Step 5 'Open its Settings' 'about:addons > Apply Copilot > three dots > Options.'
  Line ''
  Tag warn 'Firefox removes add-ons loaded this way when it closes.'
  Bullet 'Load it again the same way next time (about 20 seconds). Profile and saved answers are kept.'
  Bullet "For a permanent install, sign $zip for free on addons.mozilla.org." DarkGray
}
$null = Ask 'Press Enter when Apply Copilot is installed'

# ---------- STEP 4: profile ----------
Stage 4 5 'Make your profile with your own AI'
Line '  Apply Copilot fills only what is in your profile. An AI chat (ChatGPT, Gemini,' Gray
Line '  Claude) interviews you and writes the file. It must ask about anything it does not know.' Gray
Line ''
Line '  Have these ready' White
Bullet 'Resume, LinkedIn and GitHub links'
Bullet 'College, degree, marks; each job or internship with dates'
Bullet 'Start date, expected annual CTC, expected monthly stipend (on-site / remote)'
Bullet 'Skills, and words you must never write'
Line ''
Tag warn 'Never paste passwords, PAN, Aadhaar or bank numbers into a chat.'

$md = Get-Content (Join-Path $Root 'docs\profile-prompt.md') -Raw -Encoding UTF8
$m = [regex]::Match($md, '(?s)```text\r?\n(.+?)\r?\n```')
Line ''
if ($m.Success) { Set-Clipboard -Value $m.Groups[1].Value; Tag copy 'The AI prompt is on your clipboard.' }
else { Tag note 'Open docs\profile-prompt.md and copy the prompt from it.' }
Line ''
Tag todo 'Now, in your AI chat and Apply Copilot:'
Line ''
Do-Step 1 'Open your AI chat, paste (Ctrl+V), send, and answer its questions'
Do-Step 2 'Copy the JSON it gives you and save it as profile.json' 'Notepad: paste, File > Save as, "Save as type: All files", name profile.json.'
Do-Step 3 'In Apply Copilot Settings, click "Import file" and pick profile.json'
Do-Step 4 'Optional: AI drafts' 'Free key at build.nvidia.com/settings. Paste it under Settings > AI, then "Test key".'
$open = Ask 'Open the full instructions in Notepad? (y/N)'
if ($open -match '^[yY]') { Start-Process notepad.exe (Join-Path $Root 'docs\profile-prompt.md') }

# ---------- STEP 5: use ----------
Stage 5 5 'Apply'
Do-Step 1 'Open a job application' 'Greenhouse, Lever, Ashby, Workable, Keka, Workday, or any site via the toolbar icon.'
Do-Step 2 'Click "Autofill this page" (bottom right) or press Alt+Shift+F'
Do-Step 3 'Read the side panel' 'Needs you, To check, You choose. Answer what is left.'
Do-Step 4 'Click ? in the panel for a 1-minute tour'
Do-Step 5 'Review everything and click Submit yourself' 'Apply Copilot never submits.'
Line ''
Tag done 'Setup finished.'
Tag note 'After a "git pull", run setup.bat again and click Reload on the extension.'
Line ''
