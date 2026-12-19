FROM eclipse-temurin:21-jdk AS build
WORKDIR /src
COPY src ./src
RUN javac -d /out $(find src/main -name "*.java")

FROM eclipse-temurin:21-jre
RUN useradd --system --uid 10001 ledger
COPY --from=build /out /app
USER ledger
ENV PORT=8083
EXPOSE 8083
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=70", "-cp", "/app", "org.saplaya.eoffice.ledger.Main"]
