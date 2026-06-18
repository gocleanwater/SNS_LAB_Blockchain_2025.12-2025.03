import os
import random
import threading
import time

import requests

PI1_PORT = 60001
URL = f"http://127.0.0.1:{PI1_PORT}/transaction/broadcast"


def read_dht22():
  # TODO: 네가 쓰는 라이브러리로 temp/hum 읽기
  # 예시:
  temp_c = 25.1
  hum = 44.0
  return temp_c, hum


def sensor_loop():
  session = requests.Session()
  while True:
    try:
      temp_c, hum = read_dht22()
      payload = {
        "temp_c": float(temp_c),
        "hum": float(hum),
        "sender": "sensor_pi_1",
        "recipient": "blockchain_net",
        "measuredAt": int(time.time() * 1000),
      }
      r = session.post(URL, json=payload, timeout=3)
      print("[sensor] sent:", r.status_code, r.text[:120])
    except Exception as e:
      print("[sensor] ERR:", e)
    time.sleep(float(os.getenv("SENSOR_PERIOD_SEC", "2")))


def synth_loop():
  synth_rps = float(os.getenv("SYNTH_RPS", "0"))
  if synth_rps <= 0:
    print("[synth] disabled (SYNTH_RPS=0)")
    return

  session = requests.Session()
  interval = 1.0 / synth_rps
  next_ts = time.monotonic()

  base_temp = float(os.getenv("SYNTH_BASE_TEMP", "25.0"))
  base_hum = float(os.getenv("SYNTH_BASE_HUM", "45.0"))
  jitter_temp = float(os.getenv("SYNTH_JITTER_TEMP", "0.3"))
  jitter_hum = float(os.getenv("SYNTH_JITTER_HUM", "1.0"))

  sent_in_window = 0
  window_start = time.monotonic()

  while True:
    now = time.monotonic()
    if now < next_ts:
      time.sleep(next_ts - now)
    else:
      next_ts = now

    next_ts += interval

    try:
      temp_c = base_temp + random.uniform(-jitter_temp, jitter_temp)
      hum = base_hum + random.uniform(-jitter_hum, jitter_hum)
      payload = {
        "temp_c": float(temp_c),
        "hum": float(hum),
        "sender": "synthetic_pi_1",
        "recipient": "blockchain_net",
        "measuredAt": int(time.time() * 1000),
      }
      session.post(URL, json=payload, timeout=3)
      sent_in_window += 1

      if time.monotonic() - window_start >= 1.0:
        print(f"[synth] sent ~{sent_in_window} tx/s")
        sent_in_window = 0
        window_start = time.monotonic()
    except Exception as e:
      print("[synth] ERR:", e)


if __name__ == "__main__":
  threading.Thread(target=sensor_loop, daemon=True).start()
  threading.Thread(target=synth_loop, daemon=True).start()

  while True:
    time.sleep(3600)
