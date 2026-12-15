#requires -Version 5.1
<#
  Painel interativo do Chrome Automation.
  Abre um menu no console para executar as funcoes da ferramenta sem digitar comandos.
  Uso: .\Abrir Painel.bat   (ou powershell -ExecutionPolicy Bypass -File painel.ps1)
  Teste rapido (sem abrir o menu): powershell -ExecutionPolicy Bypass -File painel.ps1 -SelfTest
#>
param(
  [switch]$SelfTest
)

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }

$scriptDir = $PSScriptRoot
$cli = Join-Path $scriptDir 'cli.mjs'
$porta = 9222

try { $Host.UI.RawUI.WindowTitle = 'Painel - Chrome Automation' } catch { }

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host 'Node.js nao encontrado no PATH. Instale o Node.js 22+ e tente novamente.' -ForegroundColor Red
  exit 1
}
if (-not (Test-Path -LiteralPath $cli)) {
  Write-Host "Nao encontrei o arquivo cli.mjs em: $scriptDir" -ForegroundColor Red
  exit 1
}

function Get-ChromeStatus {
  try {
    $v = Invoke-RestMethod -Uri "http://127.0.0.1:$porta/json/version" -TimeoutSec 2
    return $v.Browser
  } catch {
    return $null
  }
}

function Ensure-Chrome {
  $browser = Get-ChromeStatus
  if ($browser) { return $browser }
  Write-Host 'Chrome de automacao fechado. Iniciando...' -ForegroundColor Yellow
  & node $cli launch | Out-Null
  Start-Sleep -Seconds 1
  $browser = Get-ChromeStatus
  if (-not $browser) { throw "Nao foi possivel iniciar o Chrome com depuracao na porta $porta." }
  return $browser
}

# Executa a CLI mostrando a saida e devolve o codigo de saida.
function Invoke-Cli {
  param([string[]]$CliArgs)
  & node $cli @CliArgs | Out-Host
  return $LASTEXITCODE
}

function Pause-Panel {
  Write-Host ''
  [void](Read-Host 'Pressione Enter para voltar ao painel')
}

# ---------------------------------------------------------------- SelfTest
if ($SelfTest) {
  Write-Host "Pasta do projeto: $scriptDir"
  Write-Host "Node: $((& node --version 2>&1))"
  try {
    $vw = Invoke-RestMethod -Uri "http://127.0.0.1:$porta/json/version" -TimeoutSec 2
    Write-Host "Chrome CDP ($porta): ONLINE - $($vw.Browser)" -ForegroundColor Green
  } catch {
    Write-Host "Chrome CDP ($porta): offline (use a opcao 1 do painel)" -ForegroundColor Yellow
  }
  exit 0
}

# ---------------------------------------------------------------- Painel
while ($true) {
  try { Clear-Host } catch { }

  $browser = Get-ChromeStatus

  Write-Host ('=' * 62) -ForegroundColor DarkCyan
  Write-Host '  Chrome Automation - Painel de comandos' -ForegroundColor Cyan
  Write-Host ('=' * 62) -ForegroundColor DarkCyan
  Write-Host "  Pasta:  $scriptDir"
  Write-Host ("  Chrome: CDP 127.0.0.1:$porta -> ") -NoNewline
  if ($browser) { Write-Host "ONLINE ($browser)" -ForegroundColor Green }
  else { Write-Host 'OFFLINE (use a opcao 1)' -ForegroundColor Yellow }
  Write-Host ''

  Write-Host '  [1]  Abrir Chrome (com depuracao)'
  Write-Host '  [2]  Pesquisar no YouTube'
  Write-Host '  [3]  Tocar o 1o resultado do YouTube'
  Write-Host '  [4]  Navegar para um site'
  Write-Host '  [5]  Abrir nova aba'
  Write-Host '  [6]  Listar abas'
  Write-Host '  [7]  Clicar em elemento'
  Write-Host '  [8]  Digitar em campo'
  Write-Host '  [9]  Ler texto da pagina'
  Write-Host '  [10] Tirar print (screenshot)'
  Write-Host '  [11] Executar JavaScript na pagina'
  Write-Host '  [12] Ativar aba'
  Write-Host '  [13] Fechar aba'
  Write-Host '  [14] Status do Chrome'
  Write-Host '  [15] Abrir pasta do projeto'
  Write-Host '  [0]  Sair'
  Write-Host ''

  $opcao = Read-Host 'Opcao'
  if ($null -eq $opcao) { $opcao = '' }
  $opcao = $opcao.Trim()

  try {
    switch ($opcao) {
      '1' {
        [void](Invoke-Cli -CliArgs @('launch'))
        Pause-Panel
      }

      '2' {
        $q = Read-Host 'O que pesquisar no YouTube'
        if (-not [string]::IsNullOrWhiteSpace($q)) {
          [void](Ensure-Chrome)
          [void](Invoke-Cli -CliArgs @('youtube', $q))
        }
        Pause-Panel
      }

      '3' {
        $q = Read-Host 'Qual musica (ou termo) tocar no YouTube'
        if (-not [string]::IsNullOrWhiteSpace($q)) {
          [void](Ensure-Chrome)
          [void](Invoke-Cli -CliArgs @('play', $q))
        }
        Pause-Panel
      }

      '4' {
        $url = Read-Host 'URL do site'
        if (-not [string]::IsNullOrWhiteSpace($url)) {
          [void](Ensure-Chrome)
          [void](Invoke-Cli -CliArgs @('navigate', $url))
        }
        Pause-Panel
      }

      '5' {
        $url = Read-Host 'URL da nova aba (vazio = about:blank)'
        if ([string]::IsNullOrWhiteSpace($url)) { $url = 'about:blank' }
        [void](Ensure-Chrome)
        [void](Invoke-Cli -CliArgs @('newtab', $url))
        Pause-Panel
      }

      '6' {
        [void](Ensure-Chrome)
        [void](Invoke-Cli -CliArgs @('tabs'))
        Pause-Panel
      }

      '7' {
        $sel = Read-Host 'Selector CSS do elemento (ex: button.enviar)'
        if (-not [string]::IsNullOrWhiteSpace($sel)) {
          [void](Ensure-Chrome)
          [void](Invoke-Cli -CliArgs @('click', $sel))
        }
        Pause-Panel
      }

      '8' {
        $sel = Read-Host 'Selector CSS do campo (ex: input[name=q])'
        if (-not [string]::IsNullOrWhiteSpace($sel)) {
          $texto = Read-Host 'Texto a digitar'
          $enter = Read-Host 'Enviar Enter no final? (s/N)'
          $lista = @('type', $sel, $texto)
          if ($enter -match '^(s|sim|y|yes)$') { $lista += '--enter' }
          [void](Ensure-Chrome)
          [void](Invoke-Cli -CliArgs $lista)
        }
        Pause-Panel
      }

      '9' {
        $sel = Read-Host 'Selector CSS (vazio = pagina inteira)'
        [void](Ensure-Chrome)
        if ([string]::IsNullOrWhiteSpace($sel)) {
          [void](Invoke-Cli -CliArgs @('text'))
        } else {
          [void](Invoke-Cli -CliArgs @('text', $sel))
        }
        Pause-Panel
      }

      '10' {
        $padrao = Join-Path $scriptDir ("prints\captura-" + (Get-Date -Format 'yyyyMMdd-HHmmss') + ".png")
        $arquivo = Read-Host "Arquivo de saida (Enter = $padrao)"
        if ([string]::IsNullOrWhiteSpace($arquivo)) { $arquivo = $padrao }
        [void](Ensure-Chrome)
        $codigo = Invoke-Cli -CliArgs @('screenshot', $arquivo)
        if ($codigo -eq 0) {
          $caminho = $arquivo
          if (-not [System.IO.Path]::IsPathRooted($caminho)) {
            $caminho = Join-Path $scriptDir $caminho
          }
          Write-Host "Print salvo em: $caminho" -ForegroundColor Green
        }
        Pause-Panel
      }

      '11' {
        $js = Read-Host 'Expressao JavaScript'
        if (-not [string]::IsNullOrWhiteSpace($js)) {
          [void](Ensure-Chrome)
          [void](Invoke-Cli -CliArgs @('eval', $js))
        }
        Pause-Panel
      }

      '12' {
        [void](Ensure-Chrome)
        [void](Invoke-Cli -CliArgs @('tabs'))
        Write-Host ''
        $tab = Read-Host 'Aba (indice/id/trecho de titulo ou URL; Enter = primeira)'
        if ([string]::IsNullOrWhiteSpace($tab)) {
          [void](Invoke-Cli -CliArgs @('activate'))
        } else {
          [void](Invoke-Cli -CliArgs @('--tab', $tab, 'activate'))
        }
        Pause-Panel
      }

      '13' {
        [void](Ensure-Chrome)
        [void](Invoke-Cli -CliArgs @('tabs'))
        Write-Host ''
        $tab = Read-Host 'Aba a fechar (indice/id/trecho de titulo ou URL)'
        if (-not [string]::IsNullOrWhiteSpace($tab)) {
          [void](Invoke-Cli -CliArgs @('close-tab', $tab))
        }
        Pause-Panel
      }

      '14' {
        if (Get-ChromeStatus) {
          [void](Invoke-Cli -CliArgs @('status'))
        } else {
          Write-Host "Chrome de automacao esta fechado (porta $porta). Use a opcao 1." -ForegroundColor Yellow
        }
        Pause-Panel
      }

      '15' {
        Start-Process explorer.exe -ArgumentList $scriptDir
      }

      '0' {
        exit 0
      }

      default {
        Write-Host 'Opcao invalida.' -ForegroundColor Yellow
        Start-Sleep -Milliseconds 800
      }
    }
  } catch {
    Write-Host ''
    Write-Host "Erro: $($_.Exception.Message)" -ForegroundColor Red
    Pause-Panel
  }
}
