# REPLICA - istruzioni per l'LLM che attiva "NutriTrack PRO" su un PC nuovo

Sei un assistente (Claude, Codex, agy...) e l'utente ti ha chiesto di rendere attivo questo
progetto su una postazione nuova. Segui i passi in ordine. Dove c'è **CHIEDI**, fermati e chiedi
all'utente; non inventare valori. Rispondi in italiano, passo passo, in parole semplici.

Regole:
- Mai leggere, stampare o scrivere nei file valori di chiavi o token: controlla solo se una variabile
  esiste (`[string]::IsNullOrEmpty([Environment]::GetEnvironmentVariable("NOME","User"))`).
- Non chiedere mai di incollare una chiave in chat: l'utente la salva come variabile utente di Windows
  (icona "Collega account" se c'è, altrimenti `[Environment]::SetEnvironmentVariable("NOME","valore","User")`
  scritto da lui in PowerShell).
- Prima di costi o cambi su servizi esterni chiedi conferma.
- Codice: `gh auth login -h github.com --web` se serve (il codice si conferma su
  https://github.com/login/device, anche dal telefono), poi
  `git clone https://github.com/nuovorossi1-blip/nutritrack-pro` dentro `C:\Users\<utente>\Remoto\progetti`.

## Pubblicazione: attenzione
Questo repository è legato a **Vercel**: un push su `main` può pubblicare online da solo e consuma i limiti
del piano gratuito (già esauriti in passato). **Mai fare push o deploy senza l'ok esplicito dell'utente.**

## Cosa fa e come gira oggi
Calcolatore di calorie e macro (React + Vite), con login e salvataggio su **Supabase** (account `smaugdrago`),
pubblicato su Vercel. Sul PC originale gira anche una copia locale su `http://127.0.0.1:5180`
(attività **"NutriTrack PRO locale"**, `scripts/avvia-pc.vbs` → `vite preview`), raggiungibile da fuori su
`nutritrack.redapp.dev` (regola nel tunnel Cloudflare `pc-windows`). Funzioni AI in `server/` e `api/`.

## 1. Cosa chiedere subito all'utente
**CHIEDI**:
1. Serve la copia locale sul PC nuovo, o basta quella su Vercel?
2. `nutritrack.redapp.dev` deve puntare al PC nuovo, restare sul vecchio, o andare su Vercel?
3. Accesso a Supabase (`smaugdrago@gmail.com`) per le variabili.

## 2. Programmi
Node.js 22, Git, GitHub CLI; `cloudflared` se il sito pubblico punta al PC; JDK 21 e Android SDK solo per l'APK.

## 3. Chiavi
File `.env.local` (mai su GitHub, non leggerlo né stamparlo) con `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`
(Supabase → Project Settings → API). **CHIEDI** all'utente di crearlo o copiarlo dal PC vecchio. Le chiavi
delle funzioni AI stanno nelle variabili del progetto Vercel: guarda `api/` e `server/` per i nomi.

## 4. Copia locale (solo se serve)
1. `npm ci`, `npm run build` (serve `dist`; da rifare dopo ogni modifica).
2. Attività **"NutriTrack PRO locale"** all'accesso:
```powershell
$a = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument "`"$((Get-Location).Path)\scripts\avvia-pc.vbs`""
Register-ScheduledTask -TaskName 'NutriTrack PRO locale' -Action $a -Trigger (New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME") -Force
```
3. Sito pubblico dal PC: nome pubblico `nutritrack.redapp.dev` → `http://127.0.0.1:5180` nel tunnel Cloudflare
   (**CHIEDI** conferma prima di cambiarlo: oggi punta al PC vecchio).

## 5. Prove
`npm test`, `npm run build`; `http://127.0.0.1:5180` si apre; login con un account di prova.
