#requires -Version 5.1
[CmdletBinding()]
param([switch]$NewToken)

$ErrorActionPreference = 'Stop'

if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT) {
    throw 'Запустите проверку в Windows. Для хранения токена используется защита профиля Windows.'
}

if ($PSVersionTable.PSEdition -eq 'Desktop') {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
}

$settingsDirectory = Join-Path $env:LOCALAPPDATA 'SnailExhibition'
$tokenFile = Join-Path $settingsDirectory 'telegram-token.clixml'
$saveToken = $NewToken -or -not (Test-Path -LiteralPath $tokenFile)

if ($saveToken) {
    Write-Host 'Шаг 1 из 3. Скопируйте токен нового бота из переписки с @BotFather в Telegram.'
    $secret = Read-Host 'Вставьте токен из BotFather. Ввод скрыт' -AsSecureString
    $credential = [pscredential]::new('TelegramBot', $secret)
} else {
    $credential = Import-Clixml -LiteralPath $tokenFile
}

function Invoke-TelegramBotApi {
    param([string]$Method, [hashtable]$Payload = @{})

    $token = $credential.GetNetworkCredential().Password
    if ($token -cnotmatch '^\d+:[A-Za-z0-9_-]+$') {
        throw 'Формат токена неверный. Запустите проверку с параметром -NewToken и вставьте токен из BotFather целиком.'
    }

    try {
        $response = Invoke-RestMethod -Method Post -Uri "https://api.telegram.org/bot$token/$Method" `
            -ContentType 'application/json; charset=utf-8' -Body (ConvertTo-Json -InputObject $Payload -Compress) `
            -TimeoutSec 25 -MaximumRedirection 0 -UseBasicParsing -Verbose:$false -Debug:$false
    } catch {
        # The original HTTP error can include the request URL, which contains the token.
        $status = [int]$_.Exception.Response.StatusCode
        switch ($status) {
            401 { throw 'Telegram отклонил токен. Запустите проверку с параметром -NewToken.' }
            409 { throw 'Проверка требует нового бота без другого запущенного обработчика сообщений.' }
            default { throw "Не удалось выполнить запрос Telegram ($Method). Проверьте подключение и повторите попытку." }
        }
    }

    if (-not $response.ok) {
        throw "Telegram не подтвердил выполнение запроса ($Method)."
    }

    $response.result
}

$bot = Invoke-TelegramBotApi 'getMe'
if ($saveToken) {
    $null = New-Item -ItemType Directory -Path $settingsDirectory -Force
    $credential | Export-Clixml -LiteralPath $tokenFile
}

$startCode = [guid]::NewGuid().ToString('N')
$startUrl = "https://t.me/$($bot.username)?start=$startCode"
Write-Host 'Шаг 2 из 3. В открывшемся чате Telegram нажмите «Старт» под аккаунтом организатора.'
Write-Host "Если чат не открылся, скопируйте эту ссылку в браузер: $startUrl"
Start-Process $startUrl -ErrorAction SilentlyContinue
Write-Host 'Проверка ждёт до пяти минут.'

$deadline = [datetime]::UtcNow.AddMinutes(5)
$offset = 0
while ([datetime]::UtcNow -lt $deadline) {
    $updates = Invoke-TelegramBotApi 'getUpdates' @{ offset = $offset; timeout = 15 }
    foreach ($update in $updates) {
        $offset = $update.update_id + 1
        $message = $update.message
        if ($message.chat.type -eq 'private' -and $message.text -ceq "/start $startCode") {
            $null = Invoke-TelegramBotApi 'sendMessage' @{
                chat_id = $message.chat.id
                text = 'Выставка «Улитки». Это тестовое сообщение для проверки доставки организатору.'
            }
            Write-Host 'Шаг 3 из 3. Проверьте, появилось ли тестовое сообщение в личном чате с ботом.'
            Write-Host "Идентификатор личного чата (TELEGRAM_CHAT_ID): $($message.chat.id)"
            return
        }
    }
}

throw 'Команда «Старт» по ссылке проверки не получена. Запустите проверку снова и откройте новую ссылку.'
