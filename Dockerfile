FROM node:24.13.1-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY angular.json tsconfig*.json ./
COPY public/ public/
COPY src/ src/
RUN npm run build -- --configuration production

FROM nginx:stable-alpine
ENV BACKEND_URL=http://host.docker.internal:8081
COPY nginx.conf /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist/demopfe/browser/ /usr/share/nginx/html/
EXPOSE 80
