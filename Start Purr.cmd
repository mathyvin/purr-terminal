@echo off
rem Starts the app without a console window that stays open.
rem The main file is named on purpose: "electron ." would load the old app.js of the draft in the parent folder.
cd /d "%~dp0"
start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0main.js"
