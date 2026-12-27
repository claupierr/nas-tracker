# Tracker : image du serveur. Les données vivent dans le volume /app/data, jamais dans l'image.
FROM python:3.14-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt \
 && useradd --uid 1000 --no-create-home tracker \
 && install -d -o tracker -g tracker -m 750 data
COPY . .
USER tracker
VOLUME /app/data
EXPOSE 8101
HEALTHCHECK --interval=60s --timeout=5s --start-period=20s CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8101/sante', timeout=4)"]
CMD ["python", "-m", "uvicorn", "principal:app", "--app-dir", "serveur", "--host", "0.0.0.0", "--port", "8101", "--no-server-header"]
