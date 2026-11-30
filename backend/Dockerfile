# syntax=docker/dockerfile:1
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
# Restore first so the layer is cached until a csproj changes.
COPY EduNestIO.Common/*.csproj EduNestIO.Common/
COPY EduNestIO.Cache.Service/*.csproj EduNestIO.Cache.Service/
COPY EduNestIO.WebServices.DataAccess/*.csproj EduNestIO.WebServices.DataAccess/
COPY EduNestIO.WebServices.Business/*.csproj EduNestIO.WebServices.Business/
COPY EduNestIO.WebServices.RestAPI/*.csproj EduNestIO.WebServices.RestAPI/
RUN dotnet restore EduNestIO.WebServices.RestAPI/EduNestIO.WebServices.RestAPI.csproj
COPY EduNestIO.Common/ EduNestIO.Common/
COPY EduNestIO.Cache.Service/ EduNestIO.Cache.Service/
COPY EduNestIO.WebServices.DataAccess/ EduNestIO.WebServices.DataAccess/
COPY EduNestIO.WebServices.Business/ EduNestIO.WebServices.Business/
COPY EduNestIO.WebServices.RestAPI/ EduNestIO.WebServices.RestAPI/
RUN dotnet publish EduNestIO.WebServices.RestAPI/EduNestIO.WebServices.RestAPI.csproj -c Release -o /app --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app
COPY --from=build /app .
# Non-root user (the base image ships "app"); logs go to a writable volume.
RUN mkdir -p /app/logs && chown -R app:app /app/logs
USER app
ENV ASPNETCORE_URLS=http://+:8080 \
    ASPNETCORE_ENVIRONMENT=Production \
    App__LogDirectory=/app/logs
EXPOSE 8080
ENTRYPOINT ["dotnet", "EduNestIO.WebServices.RestAPI.dll"]