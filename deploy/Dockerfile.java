# Artefatos preparados pelo responsável; nenhum download/build fiscal aqui.
ARG JAVA_IMAGE=eclipse-temurin:25-jre
FROM ${JAVA_IMAGE}
ARG JAR
ARG NOTICE
WORKDIR /app
COPY ${JAR} /app/motor.jar
COPY ${NOTICE} /app/licenses/MIT
USER 10001:10001
ENTRYPOINT ["java", "-Dspring.profiles.active=offline", "-jar", "/app/motor.jar"]
