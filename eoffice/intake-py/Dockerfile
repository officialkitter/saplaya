FROM python:3.13-slim
WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY intake.py app.py ./
RUN useradd --system --uid 10001 intake
USER intake
ENV PORT=8082 PYTHONUNBUFFERED=1
EXPOSE 8082
CMD ["python", "app.py"]
