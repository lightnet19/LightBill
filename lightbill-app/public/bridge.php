<?php
/**
 * LightNetBill RouterOS v6 PHP Bridge Proxy
 * Self-contained proxy translator that converts Next.js HTTP REST calls to RouterOS Winbox binary protocol (port 8728)
 */

header('Content-Type: application/json');

/*
 * Access token. Anyone who can reach this file could otherwise use it to try
 * logins against any MikroTik it can reach, including routers on the ISP's
 * private network. Set the token in the LIGHTBILL_BRIDGE_TOKEN environment
 * variable or below (at least 32 random characters, e.g. `openssl rand -hex 24`),
 * then add it to the router's Bridge URL in Light.Bill:
 *   https://your-host/bridge.php?token=THE_TOKEN
 */
const BRIDGE_TOKEN = '';

$expectedToken = getenv('LIGHTBILL_BRIDGE_TOKEN') ?: BRIDGE_TOKEN;
if (strlen($expectedToken) < 32) {
    http_response_code(503);
    echo json_encode(['status' => 'error', 'message' => 'Bridge belum dikonfigurasi: isi BRIDGE_TOKEN (minimal 32 karakter) di bridge.php atau env LIGHTBILL_BRIDGE_TOKEN.']);
    exit;
}
$givenToken = isset($_SERVER['HTTP_X_BRIDGE_TOKEN']) ? $_SERVER['HTTP_X_BRIDGE_TOKEN'] : (isset($_GET['token']) ? $_GET['token'] : '');
if (!is_string($givenToken) || !hash_equals($expectedToken, $givenToken)) {
    http_response_code(401);
    echo json_encode(['status' => 'error', 'message' => 'Token bridge tidak valid.']);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['status' => 'error', 'message' => 'Gunakan POST.']);
    exit;
}

// 1. Parse JSON input
$inputRaw = file_get_contents('php://input');
$input = json_decode($inputRaw, true);

if (!$input || !isset($input['router']) || !isset($input['action'])) {
    echo json_encode([
        'status' => 'error',
        'message' => 'Input tidak valid. Payload harus berupa JSON berisi objek "router" dan "action".'
    ]);
    exit;
}

$router = $input['router'];
$action = $input['action'];
$params = isset($input['params']) ? $input['params'] : [];

$host = isset($router['host']) ? $router['host'] : '';
$port = isset($router['port']) ? intval($router['port']) : 8728;
$username = isset($router['username']) ? $router['username'] : '';
$password = isset($router['password']) ? $router['password'] : '';

if (empty($host) || empty($username)) {
    echo json_encode([
        'status' => 'error',
        'message' => 'Detail router (host, username) harus diisi.'
    ]);
    exit;
}

// 2. Instantiate and connect RouterosAPI
$api = new RouterosAPI();
$api->debug = false;
$api->port = $port;
$api->timeout = 5; // Enforce short connect timeout

if (!$api->connect($host, $username, $password)) {
    echo json_encode([
        'status' => 'error',
        'message' => 'Gagal terhubung ke MikroTik API (port ' . $port . '). Pastikan IP, Port, Username, dan Password benar dan Service API MikroTik aktif.'
    ]);
    exit;
}

try {
    $result = null;

    switch ($action) {
        case 'ping':
            $result = true;
            break;

        case 'system_resource':
            $res = $api->comm('/system/resource/print');
            $result = isset($res[0]) ? $res[0] : $res;
            break;

        case 'ppp_secret_get':
            $result = $api->comm('/ppp/secret/print');
            break;

        case 'ppp_secret_add':
            $cmdParams = [];
            foreach ($params as $k => $v) {
                if ($v !== null) $cmdParams[$k] = $v;
            }
            $res = $api->comm('/ppp/secret/add', $cmdParams);
            if (isset($res['!trap'])) {
                throw new Exception($res['!trap'][0]['message']);
            }
            $result = $res;
            break;

        case 'ppp_secret_set':
            $name = isset($params['name']) ? $params['name'] : '';
            if (empty($name)) throw new Exception('Parameter "name" wajib diisi.');

            // Find the secret ID by name
            $secrets = $api->comm('/ppp/secret/print', ['?name' => $name]);
            if (empty($secrets) || !isset($secrets[0]['.id'])) {
                throw new Exception('Secret "' . $name . '" tidak ditemukan di MikroTik.');
            }
            $id = $secrets[0]['.id'];

            $cmdParams = ['.id' => $id];
            foreach ($params as $k => $v) {
                if ($k !== 'name' && $v !== null) {
                    $cmdParams[$k] = $v;
                }
            }
            $res = $api->comm('/ppp/secret/set', $cmdParams);
            if (isset($res['!trap'])) {
                throw new Exception($res['!trap'][0]['message']);
            }
            $result = $res;
            break;

        case 'ppp_secret_remove':
            $name = isset($params['name']) ? $params['name'] : '';
            if (empty($name)) throw new Exception('Parameter "name" wajib diisi.');

            $secrets = $api->comm('/ppp/secret/print', ['?name' => $name]);
            if (!empty($secrets) && isset($secrets[0]['.id'])) {
                $id = $secrets[0]['.id'];
                $res = $api->comm('/ppp/secret/remove', ['.id' => $id]);
                if (isset($res['!trap'])) {
                    throw new Exception($res['!trap'][0]['message']);
                }
            }
            $result = true;
            break;

        case 'ppp_active_get':
            $result = $api->comm('/ppp/active/print');
            break;

        case 'ppp_active_remove':
            $name = isset($params['name']) ? $params['name'] : '';
            if (empty($name)) throw new Exception('Parameter "name" wajib diisi.');

            $activeList = $api->comm('/ppp/active/print', ['?name' => $name]);
            // One account may be connected on several devices: end every session.
            foreach ($activeList as $active) {
                if (!isset($active['.id'])) continue;
                $res = $api->comm('/ppp/active/remove', ['.id' => $active['.id']]);
                if (isset($res['!trap'])) {
                    throw new Exception($res['!trap'][0]['message']);
                }
            }
            $result = true;
            break;

        case 'hotspot_user_add':
            $cmdParams = [];
            foreach ($params as $k => $v) {
                if ($v !== null) {
                    $cmdParams[$k] = $v;
                }
            }
            $res = $api->comm('/ip/hotspot/user/add', $cmdParams);
            if (isset($res['!trap'])) {
                throw new Exception($res['!trap'][0]['message']);
            }
            $result = $res;
            break;

        case 'hotspot_user_remove':
            $name = isset($params['name']) ? $params['name'] : '';
            if (empty($name)) throw new Exception('Parameter "name" wajib diisi.');

            $users = $api->comm('/ip/hotspot/user/print', ['?name' => $name]);
            if (!empty($users) && isset($users[0]['.id'])) {
                $id = $users[0]['.id'];
                $res = $api->comm('/ip/hotspot/user/remove', ['.id' => $id]);
                if (isset($res['!trap'])) {
                    throw new Exception($res['!trap'][0]['message']);
                }
            }
            $result = true;
            break;

        case 'hotspot_active_remove':
            $user = isset($params['user']) ? $params['user'] : (isset($params['name']) ? $params['name'] : '');
            if (empty($user)) throw new Exception('Parameter "user" wajib diisi.');

            $activeList = $api->comm('/ip/hotspot/active/print', ['?user' => $user]);
            foreach ($activeList as $active) {
                if (!isset($active['.id'])) continue;
                $res = $api->comm('/ip/hotspot/active/remove', ['.id' => $active['.id']]);
                if (isset($res['!trap'])) {
                    throw new Exception($res['!trap'][0]['message']);
                }
            }
            $result = true;
            break;

        case 'queue_simple_set':
            $name = isset($params['name']) ? $params['name'] : '';
            $limit = isset($params['max-limit']) ? $params['max-limit'] : '';
            if (empty($name) || empty($limit)) throw new Exception('Parameter "name" dan "max-limit" wajib diisi.');

            // Static queue named after the user, or the PPPoE dynamic queue "<pppoe-USER>".
            $queues = $api->comm('/queue/simple/print', ['?name' => $name]);
            if (empty($queues) || !isset($queues[0]['.id'])) {
                $queues = $api->comm('/queue/simple/print', ['?name' => '<pppoe-' . $name . '>']);
            }
            if (empty($queues) || !isset($queues[0]['.id'])) {
                throw new Exception('Queue untuk "' . $name . '" tidak ditemukan.');
            }
            $res = $api->comm('/queue/simple/set', ['.id' => $queues[0]['.id'], 'max-limit' => $limit]);
            if (isset($res['!trap'])) {
                throw new Exception($res['!trap'][0]['message']);
            }
            $result = true;
            break;

        case 'interface_monitor_traffic':
            $iface = isset($params['interface']) ? $params['interface'] : '';
            if (empty($iface)) throw new Exception('Parameter "interface" wajib diisi.');
            $res = $api->comm('/interface/monitor-traffic', ['interface' => $iface, 'once' => '']);
            $result = isset($res[0]) ? $res[0] : $res;
            break;

        case 'log_get':
            $result = $api->comm('/log/print');
            break;

        case 'ip_pool_get':
            $result = $api->comm('/ip/pool/print');
            break;

        case 'dhcp_lease_get':
            $result = $api->comm('/ip/dhcp-server/lease/print');
            break;

        default:
            throw new Exception('Action "' . $action . '" tidak dikenali.');
    }

    echo json_encode([
        'status' => 'success',
        'result' => $result
    ]);

} catch (Exception $e) {
    echo json_encode([
        'status' => 'error',
        'message' => $e->getMessage()
    ]);
} finally {
    $api->disconnect();
}

/**
 * Self-Contained RouterOS API Client Class
 */
class RouterosAPI {
    public $debug = false;
    public $port = 8728;
    public $timeout = 5;
    public $attempts = 2;
    public $delay = 1;

    private $socket;
    private $connected = false;

    public function connect($ip, $login, $password) {
        for ($attempt = 1; $attempt <= $this->attempts; $attempt++) {
            $this->connected = false;
            $this->socket = @fsockopen($ip, $this->port, $errNo, $errStr, $this->timeout);
            if ($this->socket) {
                socket_set_timeout($this->socket, $this->timeout);
                $this->write('/login');
                $response = $this->read(false);
                if (isset($response[0]) && $response[0] == '!done') {
                    // Match newer ROS login style (direct credentials or challenge response)
                    if (isset($response[1]) && preg_match('/=ret=([a-fA-F0-9]+)/', $response[1], $matches)) {
                        // Old style challenge-response handshake
                        $chal = pack('H*', $matches[1]);
                        $new_pass = md5("\0" . $password . $chal);
                        $this->write('/login', false);
                        $this->write('=name=' . $login, false);
                        $this->write('=response=00' . $new_pass);
                        $response = $this->read(false);
                        if (isset($response[0]) && $response[0] == '!done') {
                            $this->connected = true;
                            break;
                        }
                    } else {
                        // New style post-v6.43 login
                        $this->write('/login', false);
                        $this->write('=name=' . $login, false);
                        $this->write('=password=' . $password);
                        $response = $this->read(false);
                        if (isset($response[0]) && $response[0] == '!done') {
                            $this->connected = true;
                            break;
                        }
                    }
                }
                fclose($this->socket);
            }
            sleep($this->delay);
        }
        return $this->connected;
    }

    public function disconnect() {
        if ($this->socket) {
            fclose($this->socket);
        }
        $this->connected = false;
    }

    public function comm($com, $arr = array()) {
        if (!$this->connected) return false;
        $this->write($com, empty($arr));
        foreach ($arr as $k => $v) {
            if (is_numeric($k)) {
                $this->write($v, false);
            } elseif ($k[0] === '?' || $k[0] === '~') {
                // Query words: ?name=value
                $this->write($k . '=' . $v, false);
            } else {
                // Attribute words must start with "=": =name=value, =.id=*1
                $this->write('=' . $k . '=' . $v, false);
            }
        }
        if (!empty($arr)) {
            $this->write('', true);
        }
        return $this->read();
    }

    private function write($command, $param2 = true) {
        if ($command) {
            $this->sendLength(strlen($command));
            fwrite($this->socket, $command);
        }
        if ($param2) {
            fwrite($this->socket, chr(0));
        }
    }

    /**
     * Reads reply sentences until "!done" (or "!fatal"). Each sentence is a
     * list of words ended by a zero-length word. With $parse = false the
     * words of all sentences are returned as one flat list (used by login).
     */
    private function read($parse = true) {
        $sentences = array();
        $words = array();
        while (true) {
            $length = $this->getLength();
            if ($length === null) {
                break; // connection closed or timed out
            }
            if ($length > 0) {
                $word = '';
                while (strlen($word) < $length) {
                    $chunk = fread($this->socket, $length - strlen($word));
                    if ($chunk === false || $chunk === '') {
                        break 2;
                    }
                    $word .= $chunk;
                }
                $words[] = $word;
                continue;
            }
            if (empty($words)) {
                continue;
            }
            $sentences[] = $words;
            $type = $words[0];
            $words = array();
            if ($type === '!done' || $type === '!fatal') {
                break;
            }
        }
        if (!$parse) {
            return $sentences ? call_user_func_array('array_merge', $sentences) : array();
        }
        return $this->parseResponse(array_map(function ($w) { return implode(chr(0), $w); }, $sentences));
    }

    private function sendLength($length) {
        if ($length < 0x80) {
            fwrite($this->socket, chr($length));
        } elseif ($length < 0x4000) {
            $length |= 0x8000;
            fwrite($this->socket, chr(($length >> 8) & 0xFF) . chr($length & 0xFF));
        } elseif ($length < 0x200000) {
            $length |= 0xC00000;
            fwrite($this->socket, chr(($length >> 16) & 0xFF) . chr(($length >> 8) & 0xFF) . chr($length & 0xFF));
        }
    }

    /** Length prefix of the next word, or null when the connection ended. */
    private function getLength() {
        $c = fread($this->socket, 1);
        if ($c === false || $c === '') {
            return null;
        }
        $byte = ord($c);
        if (($byte & 0x80) == 0x00) {
            return $byte;
        }
        if (($byte & 0xC0) == 0x80) {
            $extra = 1; $len = $byte & 0x3F;
        } elseif (($byte & 0xE0) == 0xC0) {
            $extra = 2; $len = $byte & 0x1F;
        } elseif (($byte & 0xF0) == 0xE0) {
            $extra = 3; $len = $byte & 0x0F;
        } else {
            $extra = 4; $len = 0;
        }
        for ($i = 0; $i < $extra; $i++) {
            $c = fread($this->socket, 1);
            if ($c === false || $c === '') {
                return null;
            }
            $len = ($len << 8) + ord($c);
        }
        return $len;
    }

    private function parseResponse($response) {
        $parsed = array();
        foreach ($response as $line) {
            $parts = explode(chr(0), $line);
            $type = array_shift($parts);
            if ($type == '!re' || $type == '!done' || $type == '!trap') {
                $row = array();
                foreach ($parts as $part) {
                    if (strpos($part, '=') === 0) {
                        $item = explode('=', substr($part, 1), 2);
                        if (count($item) == 2) {
                            $row[$item[0]] = $item[1];
                        }
                    }
                }
                if ($type == '!trap') {
                    $parsed['!trap'][] = $row;
                } elseif ($type == '!re' || !empty($row)) {
                    // A bare "!done" ends the reply; it is not a record.
                    $parsed[] = $row;
                }
            }
        }
        return $parsed;
    }
}
