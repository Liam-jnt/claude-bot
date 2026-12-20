@echo off
rem Envoie le dossier claude-bot sur ton serveur et l'installe (il demandera le mot de passe du serveur).
rem Tu peux le relancer pour mettre le serveur à jour : l'état du bot sur le serveur est gardé.
set /p IP=Adresse IP du serveur : 
cd /d "%~dp0.."
ssh root@%IP% "mkdir -p /opt/claude-bot"
scp -r server.js package.json lib public deploy root@%IP%:/opt/claude-bot/
if exist .env scp .env root@%IP%:/opt/claude-bot/.env
rem L'historique du bot n'est envoyé que la première fois (pour ne pas écraser celui du serveur).
ssh root@%IP% "test -d /opt/claude-bot/data"
if errorlevel 1 if exist data scp -r data root@%IP%:/opt/claude-bot/
ssh -t root@%IP% "bash /opt/claude-bot/deploy/installer-serveur.sh"
echo.
echo IMPORTANT : maintenant que le bot tourne sur le serveur, ne lance plus "Lancer Claude Bot.cmd" sur ton PC
echo avec les memes cles, sinon deux bots passeraient des ordres en meme temps.
pause
