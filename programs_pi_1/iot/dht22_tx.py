import time
import requests

import board
import adafruit_dht

# ===== 설정 =====
NODE_API = "http://127.0.0.1:60001/transaction/broadcast"
SENSOR_ID = "dht22-raspi-01"
INTERVAL_SEC = 5
DHT_PIN = board.D4

sess = requests.Session()

def main():
    dht = adafruit_dht.DHT22(DHT_PIN, use_pulseio=False)

    try:
        while True:
            try:
                temp_c = dht.temperature
                hum = dht.humidity

                if temp_c is None or hum is None:
                    print("Read returned None, retry...")
                    time.sleep(max(2, INTERVAL_SEC))
                    continue

                payload = {
                    "temp_c": float(temp_c),
                    "hum": float(hum),
                    "sender": SENSOR_ID,
                    "recipient": "blockchain-ledger",
                }

                r = sess.post(NODE_API, json=payload, timeout=5)
                print(f"[OK] T={temp_c:.1f}C H={hum:.1f}% -> {r.status_code} {r.text}")

            except RuntimeError as e:
                print("RuntimeError:", e)
                time.sleep(max(2, INTERVAL_SEC))

            except requests.RequestException as e:
                print("RequestException:", e)
                time.sleep(max(2, INTERVAL_SEC))

            except Exception as e:
                print("Unexpected error:", e)
                time.sleep(max(2, INTERVAL_SEC))

            time.sleep(INTERVAL_SEC)

    finally:
        try:
            dht.exit()
        except Exception:
            pass

if __name__ == "__main__":
    main()
