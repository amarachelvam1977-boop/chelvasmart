@echo off
setlocal
cd /d "%~dp0"

if not exist ".venv" (
  echo Creating Python virtual environment...
  python -m venv .venv
)

call .venv\Scripts\activate.bat
echo Installing / updating dependencies...
python -m pip install --quiet --upgrade pip
pip install --quiet -r requirements.txt

if not exist ".env" (
  if exist ".env.example" copy .env.example .env >nul
  echo Created .env from .env.example ^(optional: add GEMINI_API_KEY or OPENAI_API_KEY^).
)

python run.py
