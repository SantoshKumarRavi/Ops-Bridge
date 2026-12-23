FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /src
COPY pom.xml ./
COPY config-server ./config-server
COPY registry ./registry
COPY provider ./provider
COPY caller ./caller
RUN mvn -B -DskipTests package && mkdir /jars && cp config-server/target/config-server-1.0.0.jar /jars/config.jar && cp registry/target/service-registry-1.0.0.jar /jars/registry.jar && cp provider/target/synthetic-provider-1.0.0.jar /jars/provider.jar && cp caller/target/discovery-caller-1.0.0.jar /jars/caller.jar
FROM node:24-bookworm-slim AS node
FROM eclipse-temurin:21-jre-noble
WORKDIR /app
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=build /jars /app/jars
COPY hosted.mjs /app/
ENV JAVA_TOOL_OPTIONS="-Xms24m -Xmx80m -XX:MaxMetaspaceSize=112m -XX:ReservedCodeCacheSize=20m -XX:+UseSerialGC -XX:ActiveProcessorCount=1 -XX:TieredStopAtLevel=1 -Xss320k -Djava.security.egd=file:/dev/urandom"
USER 10001
ENTRYPOINT ["/usr/local/bin/node","/app/hosted.mjs"]
