#!/bin/bash
# Local control for the Colab GPU:  cloud.sh start | stop | status | tunnel | log
# Commands run on the VM through Colab's code runner (colab exec); one SSH connection carries the tunnel,
# which makes the VM's model server appear at http://127.0.0.1:8180 on this laptop.
D=~/AI/cloud; S=lai; PORT=8180
say() { echo "$*"; echo "$(date +%T) $*" >> $D/cloud.log; }
session_up() { colab sessions 2>/dev/null | grep -q "^\[$S\]"; }
server_up() { curl -sf -m 3 127.0.0.1:$PORT/health >/dev/null; }
tunnel_pid() { pgrep -f "ssh .*-L 127.0.0.1:$PORT:127.0.0.1:18080" | head -1; }
# remote <script-file|-> : run a bash script on the VM, print its output (retries: the runner can drop)
remote() {
  local body; body=$(cat "${1:--}")
  for try in 1 2 3; do
    out=$( { printf '%%%%bash\n'; printf '%s\n' "$body"; echo 'true'; } | timeout "${2:-600}" colab exec -s $S --timeout 0 2>&1 )
    if ! grep -q "Connection was lost\|Traceback\|Error" <<< "$out"; then printf '%s\n' "$out"; return 0; fi
    sleep 5
  done
  printf '%s\n' "$out" | tail -3; return 1
}
open_tunnel() {
  server_up && return 0
  [ -n "$(tunnel_pid)" ] && kill $(tunnel_pid) 2>/dev/null && sleep 1
  setsid ssh -o "ProxyCommand=colab ssh --proxy-mode --force -s $S" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null \
    -o LogLevel=ERROR -o BatchMode=yes -o ServerAliveInterval=30 -o ServerAliveCountMax=3 -o ExitOnForwardFailure=yes \
    -N -L 127.0.0.1:$PORT:127.0.0.1:18080 root@colab > $D/tunnel.log 2>&1 < /dev/null &
  for i in $(seq 25); do server_up && return 0; sleep 1; done; return 1
}
case "${1:-status}" in
  start)
    if ! session_up; then
      say "asking Colab for a T4 GPU…"
      timeout 300 colab new -s $S --gpu T4 >> $D/cloud.log 2>&1 || { say "ERROR: Colab didn't give a GPU right now (free GPUs run out at busy times; try again later)"; exit 1; }
    fi
    say "starting model downloads on Colab…"
    { echo "cat > /content/remote_models.sh <<'LAI_EOF'"; cat $D/remote_models.sh; echo "LAI_EOF"
      echo 'chmod +x /content/remote_models.sh; pgrep -f "^/bin/bash /content/remote_models.sh" >/dev/null || setsid -f nohup /content/remote_models.sh >> /content/models.log 2>&1 < /dev/null'
      echo 'for i in $(seq 240); do [ -f /content/models/glm47-flash-heresy.gguf.done ] && break; sleep 5; done; echo "main model ready"'; } | remote - 1300 | tail -1
    say "starting the model server on the T4…"
    { echo "cat > /content/remote_start.sh <<'LAI_EOF'"; cat $D/remote_start.sh; echo "LAI_EOF"; echo 'bash /content/remote_start.sh'; } | remote - 300 | grep -E "SERVER|ERROR|downloading" | tail -3
    open_tunnel && say "READY: cloud models at http://127.0.0.1:$PORT" || { say "ERROR: tunnel didn't come up"; exit 1; }
    ;;
  stop)
    [ -n "$(tunnel_pid)" ] && kill $(tunnel_pid)
    session_up && colab stop -s $S >> $D/cloud.log 2>&1; say "stopped (Colab GPU released)"
    ;;
  tunnel) session_up && open_tunnel && echo up || echo down ;;
  status)
    s=$(session_up && echo true || echo false); r=$(server_up && echo true || echo false); t=$([ -n "$(tunnel_pid)" ] && echo true || echo false)
    dl=""; [ "$s" = true ] && dl=$(echo 'n=$(ls /content/models/*.done 2>/dev/null | wc -l); echo "$n $(tail -1 /content/models.log 2>/dev/null)"' | remote - 60 | tail -1)
    echo "{\"session\": $s, \"tunnel\": $t, \"server\": $r, \"downloads\": \"${dl//\"/}\"}"
    ;;
  log) tail -30 $D/cloud.log ;;
  *) echo "usage: cloud.sh start|stop|status|tunnel|log"; exit 1 ;;
esac
