# moxy
##### mocking and proxying requests on localhost  
<br>

## Setup:
#### Install go
Follow instructions here: https://go.dev/doc/install  
  

#### Add alias
Add to ~/.zshrc: 
```sh
alias moxy="cd /home/matti/projects/moxy && go run main.go"
```
<br>
  
  
#### Edit config
First time starting moxy a config.yml file will be created
<br>
  
  
## Run:  
#### Run (on default port 9097)  
```sh
$ moxy
```
    
  
#### Run on another port    
```sh
$ moxy -p 9098
```  
  
    
#### Listen on all network interfaces    
By default moxy only accepts connections from this machine (127.0.0.1 and ::1). Use `-a` to make mocks and proxies reachable from other devices or VMs. Anyone on the network can then use them, so only use it on networks you trust. The admin UI always stays reachable from this machine only.
```sh
$ moxy -a
```  
  
    
#### Show version    
```sh
$ moxy -v
```  
  
    
#### See help    
```sh
$ moxy -h
```  
<br>  
    
    
## Admin UI:
Go to http://localhost:9097/moxyadminui
<br>  <br>  
    

    
## Websocket mock:
Any message sent to ws://localhost:9097/moxywsmock will echo broadcast to all connected clients.
Test in terminal:
```sh
$ npm install -g wscat  
$ wscat -c ws://localhost:9097/moxywsmock
```  
or you can use https://github.com/mattinordstrom/moxy_ws_mock   
<br>  
  


## Claude Code skill:
Set up mocks and proxies by asking instead of editing json by hand ("mock GET /api/users/123 as a 500").
See [claude-skill/README.md](claude-skill/README.md) for how to install it.
<br>  
  


## Quick notes:
- Json files will be read for every request (cached for 1.5 sec), so no need to restart moxy after change in json file
- Mocks will always go before proxies.  
- Json files are read from top to bottom and request is processed at first match.
- If no match is found in Json the "Default route" will be used
- URLs will be matched "if contains", so the order and precision in the json urlpart is important
- `usePayloadFromFile` picks what a mock responds with: `false` sends `payload` (which may be `null`), `true` sends the file in `payloadFromFile`. Mocks without it use the file only when `payload` is empty or `null`
- `freezetimems` delays a mock response. It can be at most 295000 (just under the 5 minute server write timeout), a longer value makes the mock answer 500 instead
- `payload` is sent as `application/json`. Files in `payloadFromFile` get their Content-Type from the file extension, so images, XML, CSS and other files are served with the right type. Files without a known extension are sent as JSON if they contain JSON, otherwise the type is guessed from the content
- .* can be used in urlpart in mocks and proxies
- Want to run on https? Check out the README in the https directory
- Proxies check the TLS certificate of https targets. For a dev server with a self-signed certificate, set `"insecure": true` on the proxy (or `insecure: true` under `defaults` in config.yml for the default route). This skips the check, so anyone between you and that server could read or change the traffic
- Every mock hit, proxied request and error is also written to `moxy.log` (rotated at 5 MB) and served at `/moxyadminui/log`, without headers, bodies or query values, so it is safe to share with tools like Claude
- Want to copy a request as curl? Click on the small square in the log next to the request (Note that Verbose must be checked)
- Browser pages on localhost (any port) can call moxy. Pages on other origins get 403 unless listed under `cors.allowedOrigins` in config.yml, e.g. `allowedOrigins: ["http://myapp.local:3000"]`. `"*"` allows any website you visit to read mock and proxied responses
  
<br>  
<br>
______________________________________________
<br>  
<br>

## For developers:
### Run tests:  
```sh
$ go test ./... -v
```  
  
### Run UI tests:  
```sh
$ npm install && npm test
```  

  
### Run lint:  
```sh  
$ golangci-lint run -v
```  
  

  
  
### Precommit hook installation:  
```sh
$ pipx install pre-commit
$ pre-commit install
$ cd ui/tests && npm i
```  
  
  
#### Run precommit manually    
```sh
$ pre-commit run --all-files
```  

<br>

## Releasing:
1. Bump `Version` in `version/version.go` and commit.
2. Tag the commit and push the tag, e.g. `git tag v2.0.1 && git push origin v2.0.1`.

The release workflow checks that the tag matches `version.Version`, then creates the GitHub release with the commit messages since the previous tag as release notes.
