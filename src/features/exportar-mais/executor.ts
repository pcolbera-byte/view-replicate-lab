// Arquivo .cmd que grava o envio no banco do Mais Corret, no Windows.
//
// É um único arquivo: a parte de cima é um .bat (abre o PowerShell de 32 bits, onde o driver
// do Access — Jet 4.0 — existe em qualquer Windows) e o resto é o script PowerShell, com o
// pacote de operações no fim (em base64). Antes de gravar ele faz uma cópia do .mdb; tudo
// acontece numa transação: se algo falhar, nada é gravado.
import type { Pacote } from "./planejar";

const CABECALHO_BAT = [
  "<# : Corretix - envio para o Mais Corret",
  "@echo off",
  "setlocal",
  'set "CORRETIX_CMD=%~f0"',
  'set "PSX=%SystemRoot%\\SysWOW64\\WindowsPowerShell\\v1.0\\powershell.exe"',
  'if not exist "%PSX%" set "PSX=%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"',
  '"%PSX%" -NoProfile -ExecutionPolicy Bypass -STA -Command "iex ([IO.File]::ReadAllText($env:CORRETIX_CMD, [Text.Encoding]::UTF8))"',
  "echo.",
  "pause",
  "exit /b",
  "#>",
];

// Script PowerShell (Windows PowerShell 5.1). Mensagens em português; só ASCII no cabeçalho.
const SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Web.Extensions
$TITULO = 'Corretix -> Mais Corret'
function Msg($texto, $botoes = 'OK', $icone = 'Information') {
  return [System.Windows.Forms.MessageBox]::Show($texto, $TITULO, $botoes, $icone)
}
function Sair($texto) { Write-Host $texto; [void](Msg $texto 'OK' 'Error'); exit 1 }

Write-Host ''
Write-Host '  Corretix -> Mais Corret' -ForegroundColor Cyan
Write-Host '  ------------------------'

# 1. Pacote gravado no fim deste arquivo
$texto = [IO.File]::ReadAllText($env:CORRETIX_CMD, [Text.Encoding]::UTF8)
$marca = '#CORRETIX' + '-DADOS:'
$i = $texto.LastIndexOf($marca)
if ($i -lt 0) { Sair 'Arquivo incompleto: gere o envio de novo no Corretix.' }
$json = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($texto.Substring($i + $marca.Length).Trim()))
$ser = New-Object System.Web.Script.Serialization.JavaScriptSerializer
$ser.MaxJsonLength = [int]::MaxValue
$pacote = $ser.DeserializeObject($json)
if ($pacote['formato'] -ne 'corretix-para-mais') { Sair 'Este arquivo não é um envio do Corretix.' }
$ops = @($pacote['ops'])

# 2. Banco do Mais Corret: o mesmo arquivo usado para gerar o envio no Corretix
$nl = [Environment]::NewLine
$nomeArq = [string]$pacote['arquivo']
if (-not $nomeArq) { $nomeArq = 'Copiamaiscorret_bd.mdb' }
$pasta = Join-Path $env:APPDATA 'Corretix'
$lembrar = Join-Path $pasta 'banco-mais.txt'
$candidato = $null
if (Test-Path $lembrar) {
  $ult = (Get-Content $lembrar -Encoding UTF8 -TotalCount 1)
  if ($ult -and (Test-Path -LiteralPath $ult) -and ([IO.Path]::GetFileName($ult) -ieq $nomeArq)) { $candidato = $ult }
}
if (-not $candidato) {
  $locais = @((Join-Path ([Environment]::GetFolderPath('UserProfile')) 'Downloads'), [Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('MyDocuments'))
  $achados = foreach ($l in $locais) { if ($l -and (Test-Path -LiteralPath $l)) { Get-ChildItem -LiteralPath $l -Filter $nomeArq -File -ErrorAction SilentlyContinue } }
  $mais = $achados | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if ($mais) { $candidato = $mais.FullName }
}
$banco = $null
if ($candidato) {
  $r = Msg ('O envio foi gerado a partir do arquivo "' + $nomeArq + '".' + $nl + $nl + 'Gravar neste arquivo?' + $nl + $candidato + $nl + $nl + 'Sim = gravar nele    Não = escolher outro') 'YesNoCancel' 'Question'
  if ($r -eq 'Cancel') { exit 0 }
  if ($r -eq 'Yes') { $banco = $candidato }
}
if (-not $banco) {
  $dlg = New-Object System.Windows.Forms.OpenFileDialog
  $dlg.Title = 'Escolha o arquivo "' + $nomeArq + '" (o mesmo usado no Corretix)'
  $dlg.Filter = 'Banco do Access (*.mdb)|*.mdb|Todos os arquivos (*.*)|*.*'
  $dlg.FileName = $nomeArq
  $dl = (Join-Path ([Environment]::GetFolderPath('UserProfile')) 'Downloads')
  if (Test-Path -LiteralPath $dl) { $dlg.InitialDirectory = $dl }
  if ($dlg.ShowDialog() -ne 'OK') { exit 0 }
  $banco = $dlg.FileName
}
if ($banco -match 'Corretix-copias|antes-corretix') {
  Sair ('Este arquivo é uma cópia de segurança feita pelo Corretix:' + $nl + $banco + $nl + $nl + 'Escolha o arquivo "' + $nomeArq + '".')
}
Write-Host ('Banco: ' + $banco)

# 3. O Mais Corret precisa estar fechado
while ((Test-Path ([IO.Path]::ChangeExtension($banco, '.ldb'))) -or (Test-Path ([IO.Path]::ChangeExtension($banco, '.laccdb')))) {
  $aviso = 'O banco está aberto (o Mais Corret ou outro programa está usando).' + [Environment]::NewLine + 'Feche o Mais Corret em todos os computadores e clique em Repetir.' + [Environment]::NewLine + [Environment]::NewLine + 'Ignorar = continuar mesmo assim (só se tiver certeza de que ninguém está usando).'
  $r = Msg $aviso 'AbortRetryIgnore' 'Warning'
  if ($r -eq 'Abort') { exit 0 }
  if ($r -eq 'Ignore') { break }
}

# 4. Confirmação
$linhas = @()
foreach ($k in $pacote['resumo'].Keys) { $linhas += ('  - ' + $k + ': ' + $pacote['resumo'][$k]) }
if (-not $linhas.Count) { $linhas += '  (nada novo para enviar)' }
$av = @($pacote['avisos'])
$conf = 'Gravar em: ' + $banco + $nl + 'Corretora: ' + $pacote['corretora'] + $nl + 'Gerado em: ' + $pacote['gerado_em'] + $nl + $nl + ($linhas -join $nl) + $nl
if ($av.Count) { $conf += $nl + 'Avisos:' + $nl + (($av | ForEach-Object { '  ! ' + $_ }) -join $nl) + $nl }
$conf += $nl + 'Antes de gravar será feita uma cópia do banco. Continuar?'
Write-Host $conf
if ((Msg $conf 'YesNo' 'Question') -ne 'Yes') { exit 0 }
if (-not $ops.Count) { exit 0 }

# 5. Cópia de segurança
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
# (numa subpasta, para não confundir com o arquivo do Mais na hora de restaurar)
$pastaCopias = Join-Path ([IO.Path]::GetDirectoryName($banco)) 'Corretix-copias'
New-Item -ItemType Directory -Force -Path $pastaCopias | Out-Null
$copia = Join-Path $pastaCopias ([IO.Path]::GetFileNameWithoutExtension($banco) + '-antes-' + $stamp + '.mdb')
Copy-Item -LiteralPath $banco -Destination $copia
Write-Host ('Cópia de segurança: ' + $copia)

# 6. Conexão (Jet 4.0; se não houver, Access Database Engine)
function Abrir($senha) {
  $erro = $null
  foreach ($prov in 'Microsoft.Jet.OLEDB.4.0', 'Microsoft.ACE.OLEDB.12.0', 'Microsoft.ACE.OLEDB.16.0') {
    $cs = 'Provider=' + $prov + ';Data Source=' + $banco + ';Mode=Share Exclusive;'
    if ($senha) { $cs += 'Jet OLEDB:Database Password=' + $senha + ';' }
    try { $c = New-Object System.Data.OleDb.OleDbConnection($cs); $c.Open(); return $c } catch { $erro = $_.Exception.Message }
  }
  throw $erro
}
$cn = $null
try { $cn = Abrir $pacote['senha'] } catch {
  $msgErro = $_.Exception.Message
  if ($msgErro -match 'senha|password') {
    Add-Type -AssemblyName Microsoft.VisualBasic
    $s = [Microsoft.VisualBasic.Interaction]::InputBox('O banco tem senha. Digite a senha do banco do Mais Corret:', $TITULO, '')
    if (-not $s) { exit 0 }
    try { $cn = Abrir $s } catch { Sair ('Não foi possível abrir o banco: ' + $_.Exception.Message) }
  } else {
    Sair ('Não foi possível abrir o banco (feche o Mais Corret e tente de novo): ' + $msgErro)
  }
}

function Escalar($sql) { $c = $cn.CreateCommand(); $c.CommandText = $sql; return $c.ExecuteScalar() }

# 7. Confere se é o mesmo banco usado para gerar o envio
$maxProp = Escalar 'SELECT MAX(chaveproposta) FROM seg_proposta'
if ([DBNull]::Value.Equals($maxProp)) { $maxProp = 0 }
if ([int]$maxProp -lt [int]$pacote['base']['maxProposta']) {
  $cn.Close()
  Sair ('Este arquivo é mais antigo (ou diferente) do que o "' + $nomeArq + '" usado para gerar o envio no Corretix:' + $nl + $banco + $nl + $nl + 'Nada foi gravado. Escolha o mesmo arquivo usado no Corretix, ou gere o envio de novo escolhendo este arquivo.')
}

# 8. Tabela de vínculos Corretix <-> Mais (criada no primeiro envio)
$tabelas = $cn.GetSchema('Tables') | ForEach-Object { $_.TABLE_NAME }
if ($tabelas -notcontains 'corretix_sync') {
  $c = $cn.CreateCommand()
  $c.CommandText = 'CREATE TABLE corretix_sync ([uuid] TEXT(80) NOT NULL CONSTRAINT pk_corretix_sync PRIMARY KEY, [tabela] TEXT(40), [chave] LONG, [quando] DATETIME)'
  [void]$c.ExecuteNonQuery()
}
$sync = @{}
$c = $cn.CreateCommand(); $c.CommandText = 'SELECT [uuid], [chave] FROM corretix_sync'
$rd = $c.ExecuteReader()
while ($rd.Read()) { $sync[[string]$rd.GetValue(0)] = [int]$rd.GetValue(1) }
$rd.Close()

function AddP($cmd, $v) {
  $p = $cmd.CreateParameter()
  if ($null -eq $v) { $p.OleDbType = 'VarWChar'; $p.Value = [DBNull]::Value }
  elseif ($v -is [System.Collections.IDictionary]) {
    if ($v.ContainsKey('$ref')) {
      $r = [string]$v['$ref']
      if (-not $sync.ContainsKey($r)) { throw ('Referência não encontrada: ' + $r) }
      $p.OleDbType = 'Integer'; $p.Value = [int]$sync[$r]
    } elseif ($v.ContainsKey('$data')) {
      $p.OleDbType = 'Date'; $p.Value = [datetime]::ParseExact([string]$v['$data'], 'yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture)
    } else { throw 'Valor inválido no pacote' }
  }
  elseif ($v -is [bool]) { $p.OleDbType = 'Boolean'; $p.Value = $v }
  elseif ($v -is [int] -or $v -is [long]) { $p.OleDbType = 'Integer'; $p.Value = [int]$v }
  elseif ($v -is [decimal] -or $v -is [double] -or $v -is [single]) { $p.OleDbType = 'Double'; $p.Value = [double]$v }
  else { $p.OleDbType = 'VarWChar'; $p.Value = [string]$v }
  [void]$cmd.Parameters.Add($p)
}

# 9. Grava tudo numa transação
$log = New-Object System.Collections.Generic.List[string]
$tx = $cn.BeginTransaction()
$feitos = 0; $pulados = 0; $atual = ''
try {
  foreach ($o in $ops) {
    $atual = [string]$o['descricao']
    $vals = $o['valores']
    $cols = @($vals.Keys)
    $cmd = $cn.CreateCommand(); $cmd.Transaction = $tx
    if ($o['op'] -eq 'insert') {
      $uuid = [string]$o['uuid']
      if ($sync.ContainsKey($uuid)) { $pulados++; continue }
      $cmd.CommandText = 'INSERT INTO [' + $o['tabela'] + '] (' + (($cols | ForEach-Object { '[' + $_ + ']' }) -join ', ') + ') VALUES (' + (($cols | ForEach-Object { if ($null -eq $vals[$_]) { 'NULL' } else { '?' } }) -join ', ') + ')'
      foreach ($k in $cols) { if ($null -ne $vals[$k]) { AddP $cmd $vals[$k] } }
      [void]$cmd.ExecuteNonQuery()
      $idc = $cn.CreateCommand(); $idc.Transaction = $tx; $idc.CommandText = 'SELECT @@IDENTITY'
      $novo = [int]$idc.ExecuteScalar()
      $sync[$uuid] = $novo
      $sc = $cn.CreateCommand(); $sc.Transaction = $tx
      $sc.CommandText = 'INSERT INTO corretix_sync ([uuid], [tabela], [chave], [quando]) VALUES (?, ?, ?, ?)'
      AddP $sc $uuid; AddP $sc ([string]$o['tabela']); AddP $sc $novo
      $pq = $sc.CreateParameter(); $pq.OleDbType = 'Date'; $pq.Value = (Get-Date).Date; [void]$sc.Parameters.Add($pq)
      [void]$sc.ExecuteNonQuery()
      $log.Add('incluído  ' + $o['tabela'] + ' #' + $novo + '  ' + $atual)
    } else {
      $cmd.CommandText = 'UPDATE [' + $o['tabela'] + '] SET ' + (($cols | ForEach-Object { if ($null -eq $vals[$_]) { '[' + $_ + '] = NULL' } else { '[' + $_ + '] = ?' } }) -join ', ') + ' WHERE [' + $o['pk'] + '] = ?'
      foreach ($k in $cols) { if ($null -ne $vals[$k]) { AddP $cmd $vals[$k] } }
      AddP $cmd $o['chave']
      $n = $cmd.ExecuteNonQuery()
      $log.Add('alterado  ' + $o['tabela'] + ' (' + $n + ')  ' + $atual)
    }
    $feitos++
    if (($feitos % 50) -eq 0) { Write-Host ('  ' + $feitos + ' de ' + $ops.Count + '...') }
  }
  $tx.Commit()
} catch {
  $erro = $_.Exception.Message
  try { $tx.Rollback() } catch {}
  $cn.Close()
  Sair ('Erro ao gravar "' + $atual + '": ' + $erro + $nl + $nl + 'Nada foi gravado no Mais Corret. A cópia de segurança está em:' + $nl + $copia)
}
$cn.Close()

# 10. Registro e fim
$arqLog = Join-Path $pastaCopias ('corretix-envio-' + $stamp + '.log')
[IO.File]::WriteAllLines($arqLog, $log, [Text.Encoding]::UTF8)
New-Item -ItemType Directory -Force -Path $pasta | Out-Null
[IO.File]::WriteAllText($lembrar, $banco, [Text.Encoding]::UTF8)
$fim = 'Pronto! ' + $feitos + ' alteração(ões) gravada(s) em:' + $nl + $banco + $nl + '(mesmo nome e extensão: se for a cópia do Mais, já pode usar Restaurar no Mais Corret)'
if ($pulados) { $fim += $nl + $pulados + ' item(ns) já tinham sido enviados antes e foram pulados.' }
$fim += $nl + $nl + 'Cópia de segurança: ' + $copia + $nl + 'Registro: ' + $arqLog
Write-Host $fim -ForegroundColor Green
[void](Msg $fim)
`;

/** Conteúdo do arquivo .cmd (CRLF, sem BOM — o cmd não aceita BOM na 1ª linha). */
export function gerarExecutor(p: Pacote): string {
  const json = JSON.stringify(p);
  const bytes = new TextEncoder().encode(json);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const b64 = btoa(bin);
  return [...CABECALHO_BAT, ...SCRIPT.trim().split("\n"), "", `#CORRETIX-DADOS:${b64}`, ""].join(
    "\r\n",
  );
}
