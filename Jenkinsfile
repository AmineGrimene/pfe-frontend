
pipeline {
    agent any

    tools {
        nodejs 'node-22'
    }

    options {
        skipDefaultCheckout(true)
        disableConcurrentBuilds()
        timestamps()
    }

    parameters {
        booleanParam(
            name: 'DEMO_MODE',
            defaultValue: true,
            description: 'Enable simulated CI/CD stages for demonstration'
        )
    }

    stages {
        stage('Source Code Checkout') {
            steps {
                checkout scm
            }
        }

        stage('Dependency Installation') {
            steps {
                sh 'npm ci'
            }
        }

        stage('Code Validation') {
            steps {
                sh 'npx tsc --noEmit -p tsconfig.app.json'
            }
        }

        stage('Angular Production Build') {
            steps {
                sh 'npm run build -- --configuration production'
            }
        }

        stage('Unit Testing') {
            steps {
                sh 'npm test -- --watch=false'
            }
        }

        stage('Artifact Verification') {
            steps {
                sh 'test -f dist/demopfe/browser/index.html'

                archiveArtifacts(
                    artifacts: 'dist/demopfe/browser/**',
                    fingerprint: true
                )
            }
        }

        stage('SonarQube Analysis - Simulation') {
            when {
                expression { params.DEMO_MODE }
            }
            steps {
                echo 'SIMULATION: SonarQube analysis is not being executed.'
                sleep time: 90, unit: 'SECONDS'
                echo 'Simulation completed.'
            }
        }

        stage('Quality Gate - Simulation') {
            when {
                expression { params.DEMO_MODE }
            }
            steps {
                echo 'SIMULATION: No SonarQube Quality Gate was evaluated.'
                sleep time: 30, unit: 'SECONDS'
            }
        }

        stage('Docker Build - Simulation') {
            when {
                expression { params.DEMO_MODE }
            }
            steps {
                echo 'SIMULATION: Target image aymengri/demopfe-frontend.'
                echo 'No Docker build is being performed.'
                sleep time: 120, unit: 'SECONDS'
            }
        }

        stage('Docker Hub Push - Simulation') {
            when {
                expression { params.DEMO_MODE }
            }
            steps {
                echo 'SIMULATION: Docker Hub publication.'
                echo 'No image is being pushed.'
                sleep time: 90, unit: 'SECONDS'
            }
        }

        stage('Kubernetes Deployment - Simulation') {
            when {
                expression { params.DEMO_MODE }
            }
            steps {
                echo 'SIMULATION: Kubernetes deployment.'
                echo 'Cluster: docker-desktop'
                echo 'Namespace: cra'
                echo 'Deployment: demopfe-frontend'
                echo 'No Kubernetes resources are changed.'
                sleep time: 60, unit: 'SECONDS'
            }
        }
    }

    post {
        success {
            echo 'Frontend CI validation succeeded.'
            echo 'Demonstration stages do not constitute actual CD execution.'
        }
        failure {
            echo 'Frontend pipeline failed. Inspect the console output.'
        }
    }
}
