pipeline {
    agent any
    environment {
        IMAGE = 'DOCKERHUB_USERNAME/demopfe-frontend'
        NEXUS_RAW = 'https://nexus.example.org/repository/frontend-raw'
        K8S_NAMESPACE = 'default'
    }
    tools   {
        nodejs 'node-22'
            }
    stages {
        stage('Checkout') {
            steps {
                checkout scm
                script {
                    env.VERSION = "${env.BUILD_NUMBER}-" + sh(script: 'git rev-parse --short=12 HEAD', returnStdout: true).trim()
                }
            }
        }
        stage('Install dependencies') {
            steps { sh 'node -v && npm -v && npm ci' }
        }
        stage('Build Angular') {
            steps { sh 'npm run build -- --configuration production' }
        }
        stage('Run tests') {
            steps { sh 'npm test -- --watch=false' }
        }
        
        
            stage('SonarQube Analysis') {
                steps {
                    script {
                        def scannerHome = tool 'SonarQube'

                        withSonarQubeEnv(
    installationName: 'SonarQube',
    credentialsId: 'sonarqube-frontend-token'
) {
                            sh """
                                "${scannerHome}/bin/sonar-scanner" \
                                -Dsonar.projectKey=demopfe-frontend \
                                -Dsonar.projectName=demopfe-frontend \
                                -Dsonar.sources=src \
                                -Dsonar.tests=src \
                                -Dsonar.test.inclusions=**/*.spec.ts \
                                -Dsonar.exclusions=**/*.spec.ts
                            """
                        }
                    }
                }
            }

        stage('Quality Gate') {
            steps {
                timeout(time: 10, unit: 'MINUTES') {
                    waitForQualityGate abortPipeline: true
                }
            }
        }
        stage('Publish to Nexus') {
            steps {
                withCredentials([usernamePassword(credentialsId: 'nexus-raw', usernameVariable: 'NX_USER', passwordVariable: 'NX_PASSWORD')]) {
                    sh '''
                        set +x
                        tar -czf frontend.tgz -C dist/demopfe/browser .
                        curl -fsS -u "$NX_USER:$NX_PASSWORD" --upload-file frontend.tgz "$NEXUS_RAW/demopfe-frontend/$VERSION/frontend.tgz"
                    '''
                }
            }
        }
        stage('Build Docker image') {
            steps { sh 'docker build -t "$IMAGE:$VERSION" .' }
        }
        stage('Push to Docker Hub') {
            steps {
                withCredentials([usernamePassword(credentialsId: 'dockerhub', usernameVariable: 'DH_USER', passwordVariable: 'DH_TOKEN')]) {
                    sh '''
                        set +x
                        export DOCKER_CONFIG="$(mktemp -d)"
                        trap 'rm -rf "$DOCKER_CONFIG"' EXIT
                        printf '%s' "$DH_TOKEN" | docker login -u "$DH_USER" --password-stdin
                        docker push "$IMAGE:$VERSION"
                    '''
                }
            }
        }
        stage('Deploy to Kubernetes') {
            steps {
                withCredentials([file(credentialsId: 'desktop-kubeconfig', variable: 'KUBECONFIG')]) {
                    sh '''
                        deploy() {
                            kubectl --context docker-desktop -n "$K8S_NAMESPACE" "$@"
                        }
                        deploy apply -f k8s/configmap.yaml -f k8s/service.yaml
                        sed "s|DOCKERHUB_USERNAME/demopfe-frontend:IMAGE_TAG|$IMAGE:$VERSION|" k8s/deployment.yaml | deploy apply -f -
                        deploy rollout status deployment/demopfe-frontend --timeout=180s
                    '''
                }
            }
        }
    }
}
