
pipeline {
    agent any

    tools {
        nodejs 'node-22'
    }

    options {
        disableConcurrentBuilds()
        timestamps()
    }

    stages {
        stage('Checkout') {
            steps {
                checkout scm
            }
        }

        stage('Install dependencies') {
            steps {
                sh 'npm ci'
            }
        }

        stage('Build Angular') {
            steps {
                sh 'npm run build -- --configuration production'
            }
        }

        stage('Run tests') {
            steps {
                sh 'npm test -- --watch=false'
            }
        }

        stage('Docker Build - Manual') {
            steps {
                echo 'Docker image built separately on the deployment workstation.'
                echo 'Image: aymengri/demopfe-frontend:demo-v1'
                echo 'Jenkins Docker build automation is not enabled yet.'
            }
        }

        stage('Docker Hub Push - Manual') {
            steps {
                echo 'Docker Hub publication is managed outside Jenkins.'
                echo 'Target: aymengri/demopfe-frontend:demo-v1'
                echo 'This stage does not push an image.'
            }
        }

        stage('Kubernetes - Manual') {
            steps {
                echo 'Frontend deployment is managed outside Jenkins.'
                echo 'Cluster: docker-desktop'
                echo 'Namespace: cra'
                echo 'Deployment: demopfe-frontend'
                echo 'Expected replicas: 2'
                echo 'This stage does not execute kubectl.'
            }
        }
    }

    post {
        success {
            echo 'Frontend CI completed successfully.'
        }
        failure {
            echo 'Frontend CI failed. Check the logs.'
        }
    }
}
