<?php
/**
 * LightNetBill RouterOS v6 PHP Bridge Proxy
 * Self-contained proxy translator that converts Next.js HTTP REST calls to RouterOS Winbox binary protocol (port 8728)
 */

header('Content-Type: application/json');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Headers: Content-Type');
header('Access-Control-Allow-Methods: POST, OPTIONS');

// Handle preflight options request
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    exit(0);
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
            if (!empty($activeList) && isset($activeList[0]['.id'])) {
                $id = $activeList[0]['.id'];
                $res = $api->comm('/ppp/active/remove', ['.id' => $id]);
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
            } else {
                $this->write($k . '=' . $v, false);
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

    private function read($parse = true) {
        $RESPONSE = array();
        $rcvd = '';
        while (true) {
            $length = $this->getLength();
            if ($length > 0) {
                $_rcvd = '';
                while (strlen($_rcvd) < $length) {
                    $_rcvd .= fread($this->socket, $length - strlen($_rcvd));
                }
                $rcvd .= $_rcvd;
            }
            if ($length == 0) {
                if ($rcvd) {
                    if ($parse) {
                        $parsed = $this->parseResponse(array($rcvd));
                        $RESPONSE = array_merge($RESPONSE, $parsed);
                    } else {
                        $RESPONSE[] = $rcvd;
                    }
                    $rcvd = '';
                } else {
                    break;
                }
            }
        }
        return $RESPONSE;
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

    private function getLength() {
        $byte = ord(fread($this->socket, 1));
        if (($byte & 0x80) == 0x00) {
            return $byte;
        } elseif (($byte & 0xC0) == 0x80) {
            $byte &= ~0x80;
            $byte2 = ord(fread($this->socket, 1));
            return ($byte << 8) + $byte2;
        } elseif (($byte & 0xE0) == 0xC0) {
            $byte &= ~0xC0;
            $byte2 = ord(fread($this->socket, 1));
            $byte3 = ord(fread($this->socket, 1));
            return ($byte << 16) + ($byte2 << 8) + $byte3;
        }
        return 0;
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
                } else {
                    $parsed[] = $row;
                }
            }
        }
        return $parsed;
    }
}
