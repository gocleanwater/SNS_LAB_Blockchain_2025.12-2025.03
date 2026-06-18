import time
import board
import adafruit_dht

# 너가 말한 핀: BCM GPIO21 = 물리 40번
DHT_PIN = board.D4

# 라즈베리파이에서는 use_pulseio=False가 더 안정적인 경우가 많음
dht = adafruit_dht.DHT22(DHT_PIN, use_pulseio=False)

print("DHT22 test start... (Ctrl+C to stop)")

while True:
    try:
        t = dht.temperature
        h = dht.humidity

        # DHT는 간헐적으로 None을 줄 수 있어서 방어
        if t is None or h is None:
            print("None (retry)")
        else:
            print(f"Temp: {t:.1f} C, Humidity: {h:.1f} %")

    except RuntimeError as e:
        # DHT는 타이밍 때문에 종종 에러남. 재시도하면 됨.
        print("RuntimeError:", e)

    except Exception as e:
        # 여기서 터지면 배선/권한/라이브러리 문제가 많음
        print("Unexpected error:", e)

    except RuntimeError as e:
        print("RuntimeError:", e)
        time.sleep(2)
        continue


    time.sleep(3)  # DHT 계열은 보통 2초 텀 권장
