FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /app
COPY pom.xml ./
COPY .mvn ./.mvn
COPY src ./src
RUN mvn -B -ntp -DskipTests package

FROM eclipse-temurin:21-jre
WORKDIR /app
RUN mkdir -p /app/logs /app/local-data/uploads && chown -R 10001:10001 /app/logs /app/local-data
COPY --from=build /app/target/sat-academy-demo-0.1.0.jar application.jar
ENV SPRING_PROFILES_ACTIVE=production,json
USER 10001:10001
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=65", "-jar", "application.jar"]
