@echo off
if defined ORCA_CLI_TRAP_LOG echo %~n0 %* >> "%ORCA_CLI_TRAP_LOG%"
echo orca-cli-trap: a test ran %~n0 without a stub 1>&2
exit /b 97
