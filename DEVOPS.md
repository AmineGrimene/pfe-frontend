# demopfe frontend delivery

Run the PowerShell examples from the Angular repository root. Angular 21.2.25 is locked by package-lock.json (v3). Use Node 24.13.1 and npm 11.9.0. Run `npm ci`, `npm run build -- --configuration production` and `npm test -- --watch=false` to reproduce the build and Vitest checks. Output is in dist/demopfe/browser.

## API and Docker Desktop

The browser uses same-origin /api. For npm start, proxy.conf.json forwards /api/** to the development backend on port 8081. Restart ng serve after changing the target. No Angular environment files are required.

```powershell
docker build -t demopfe-frontend:local .
docker run --rm -p 127.0.0.1:8080:80 -e BACKEND_URL=http://host.docker.internal:8081 demopfe-frontend:local
```

Open http://localhost:8080. The backend must accept connections from Docker Desktop. For a backend on a shared Docker network, add --network NETWORK and use its container DNS name. Set BACKEND_URL to a trusted HTTP origin with port, without a trailing slash or /api. Nginx renders its template and resolves the backend on startup. Recreate the container after changes. The proxy preserves paths, query strings and Authorization. Check backend allowed origins if it rejects the browser Origin header. Nginx limits requests to 10 MiB.

## Kubernetes

Enable Kubernetes in Docker Desktop. Use an existing backend Service named demopfe-backend exposing port 8081 in the same namespace, or change k8s/configmap.yaml to a reachable origin before deploying. For a host backend, verify host.docker.internal resolves inside the cluster. An unresolved hostname prevents Nginx startup.

Use a published tag or publish the local image manually after Docker login. Replace the example account. For private images configure an imagePullSecret on the pod or its service account.

```powershell
$image = 'youraccount/demopfe-frontend:local-001'
docker tag demopfe-frontend:local $image
docker push $image
kubectl --context docker-desktop -n default apply -f k8s/configmap.yaml -f k8s/service.yaml
(Get-Content -Raw k8s/deployment.yaml).Replace('DOCKERHUB_USERNAME/demopfe-frontend:IMAGE_TAG', $image) | kubectl --context docker-desktop -n default apply -f -
kubectl --context docker-desktop -n default rollout status deployment/demopfe-frontend --timeout=180s
```

Open http://localhost:30080 or run `kubectl --context docker-desktop -n default port-forward service/demopfe-frontend 8080:80`. For a ConfigMap-only change, reapply it and run `kubectl --context docker-desktop -n default rollout restart deployment/demopfe-frontend`. Probes check the SPA independently of backend health.

## Jenkins setup

1. Create a Pipeline from SCM job for trusted GitHub main only, script path Jenkinsfile. Configure Git read credentials for a private repo and a GitHub push webhook to Jenkins /github-webhook/ with the GitHub plugin. Keep untrusted PRs away from this agent and its credentials.
2. Provide an isolated Linux agent labeled frontend-linux with Git, Node and npm as above, tar, curl, sed, SonarScanner CLI with its required Java runtime, Docker CLI with access to a running engine, and compatible kubectl on PATH. Verify docker info and connectivity to all services from the agent. Install Declarative Pipeline, Git, Credentials Binding and SonarQube Scanner for Jenkins.
3. Configure Jenkins SonarQube server named SonarQube with a secret text analysis token. Grant analysis rights for demopfe-frontend and configure the SonarQube webhook to https://JENKINS_HOST/sonarqube-webhook/ including the final slash. The gate blocks publication on failure or timeout. Tests run without coverage reporting. A gate requiring coverage needs a Vitest coverage provider, LCOV generation and sonar.javascript.lcov.reportPaths configured first.
4. Set NEXUS_RAW in Jenkinsfile to the HTTPS URL of a hosted raw repository without a trailing slash. Add username/password credential nexus-raw with upload access. Jenkins archives the browser output under demopfe-frontend/BUILDNUMBER-SHA/frontend.tgz. Docker independently rebuilds from the same sources and lockfile.
5. Replace DOCKERHUB_USERNAME in Jenkinsfile with the lowercase repository owner. Add username/password credential dockerhub with Docker ID and write token. Jenkins tags images with build number and short Git SHA. Keep the deployment template placeholder intact.
6. Add desktop-kubeconfig as a Jenkins secret file with embedded certificates, docker-desktop context and an API endpoint reachable from the agent. A loopback endpoint only works when the agent shares the host network. Grant namespace-scoped get/create/patch on ConfigMaps, Services and Deployments plus list/watch on Deployments. Adjust K8S_NAMESPACE if needed. Keep all credentials outside Git.

## Verify communication

Refresh a nested Angular route and verify the SPA loads. In browser DevTools Network, sign in with a test account. Check POST /api/auth/login followed by GET /api/auth/me on the frontend origin, successful JSON responses and the expected role redirect. Keep tokens private. An unauthenticated request such as `curl.exe -i http://localhost:8080/api/auth/me` should match the backend's unauthorized response. HTML suggests a routing problem. For 502 or 504 check backend DNS, service endpoints, port and Nginx logs with `kubectl --context docker-desktop -n default logs deployment/demopfe-frontend`.

