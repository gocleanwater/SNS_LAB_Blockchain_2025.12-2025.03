# 구현 시 주의사항

## 구현 시작 시 단계

1. pi_2, pi_3의 블록체인 서버를 먼저 킨다.

```
bash
pi202237752@pi202237752:~/programs $ npm run start

> start
> nodemon blockchain/dev/networkNode.js 60002 http://172.25.81.51:60002

[nodemon] 3.1.11
[nodemon] to restart at any time, enter `rs`
[nodemon] watching path(s): *.*
[nodemon] watching extensions: js,mjs,cjs,json
[nodemon] starting `node blockchain/dev/networkNode.js 60002 http://172.25.81.51:60002`
listening on port 60002...
```

2. pi_1의 블록체인 서버를 킨다.(알아서 연결이 되어 블록체인 네트워크가 된다.)

```bash
pi202237752@pi202237752:~/programs $ npm run start

> start
> PEERS=http://172.25.81.51:60002,http://172.25.85.119:60003 RR_MINING=1 nodemon blockchain/dev/networkNode.js 60001 http://172.25.85.121:60001

[nodemon] 3.1.11
[nodemon] to restart at any time, enter `rs`
[nodemon] watching path(s): *.*
[nodemon] watching extensions: js,mjs,cjs,json
[nodemon] starting `node blockchain/dev/networkNode.js 60001 http://172.25.85.121:60001`
[RR-MINE] scheduler ON
listening on port 60001...
```

3. pi_1의 서버 파이썬 코드를 실행시킨다.

```bash
pi202237752@pi202237752:~/programs/iot $ python3 ./dht22_tx.py
```

이러면 실행이 잘 된다.

---

## 무결성 검증 시

1. 이미 pi_1의 networkNode.js에 검증하기 위한 엔드포인트가 존재한다. (/tamper-block) 여기로 거짓 트랜잭션 정보를 보내기 위해 http 요청 명령을 보낸다.

```bash
pi202237752@pi202237752:~ $ curl -X POST http://172.25.85.121:60001/tamper-block   -H "Content-Type: application/json"   -d '{"blockIndex":10,"txIndex":0,"temp_c":-10,"hum":5}'
{"ok":true,"note":"tampered block=10, txIndex=0","tamperedTx":{"temp_c":-10,"hum":5,"sender":"dht22-raspi-01","recipient":"blockchain-ledger","measuredAt":1766728442868,"transactionId":"4805ab40e21f11f0be176735ab576c2e"},"warning":"chain is now INVALID unless re-mined from this block onward"}
```

2. 주기적으로 /consensus를 통해 변조된 트랜잭션 정보가 다시 복구되는지 확인해라.
