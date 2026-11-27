# Starts a QA-only copy of cog-core-api on port 8081 using ONLY the local schema cog_dop_qa.
#   - dummy AWS keys (a laptop must never reach real AWS), DynamoDB Local for the fleet "latest state", e-mail alerts OFF
#   - classpath = optional overlay folder (freshly compiled classes) + cog-core-api\target\classes + the Maven dependency jars
# Usage:  .\start-qa-backend.ps1 [-CoreApi <path to cog-core-api>] [-Overlay <folder with newer .class files>] [-Log <file>]
# One-time, to create the jar list (offline Maven is enough):  mvn -o -q dependency:build-classpath "-Dmdep.outputFile=<CoreApi>\target\qa-classpath.txt"
param(
  [string]$CoreApi = (Join-Path $PSScriptRoot '..\..\..\cog-core-api'),
  [string]$Overlay = '',
  [string]$Log = (Join-Path $PSScriptRoot 'backend-qa.log'),
  [string]$Port = '8081'
)
$CoreApi = (Resolve-Path $CoreApi).Path
$pw = (Select-String -Path "$CoreApi\src\main\resources\application-local.properties" -Pattern '^spring.datasource.password=').Line.Split('=', 2)[1]
$env:SPRING_DATASOURCE_URL = 'jdbc:mysql://localhost:3306/cog_dop_qa'      # never `cog`
$env:SPRING_DATASOURCE_PASSWORD = $pw
$env:SERVER_PORT = $Port
$env:AWS_ACCESS_KEY_ID = 'dummy'; $env:AWS_SECRET_ACCESS_KEY = 'dummy'; $env:AWS_REGION = 'us-east-1'
$env:AWS_EC2_METADATA_DISABLED = 'true'; Remove-Item Env:AWS_PROFILE -ErrorAction SilentlyContinue
$env:AWS_DYNAMODB_ENDPOINT = 'http://127.0.0.1:8002'                       # DynamoDB Local (docker, see README)
$env:DOP_ALERT_EMAIL_ENABLED = 'false'
$env:BOSON_TICKET_SHARED_SECRET = if ($env:QA_BOSON_SECRET) { $env:QA_BOSON_SECRET } else { 'qa-only-boson-ticket-secret-0123456789abcdef' }   # local test value; the backend has no default (production sets it from Secrets Manager)
$env:API_KEY = 'qa-dummy'; $env:REKOGNITION_ACCESS_KEY = 'qa-dummy'; $env:REKOGNITION_SECRET_KEY = 'qa-dummy'
$jars = (Get-Content "$CoreApi\target\qa-classpath.txt" -Raw).Trim()
$cp = ($(if ($Overlay) { "$Overlay;" } else { '' })) + "$CoreApi\target\classes;$jars"
Set-Location $CoreApi
& java -Xmx700m -cp $cp com.cognecto.iot.IotApplication --spring.profiles.active=local --spring.jpa.show-sql=false *> $Log
