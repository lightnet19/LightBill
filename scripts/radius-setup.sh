#!/bin/bash
# ==============================================================================
# Light.Bill FreeRADIUS Auto-Setup Script for Ubuntu/Debian
# ==============================================================================

# Ensure script is run as root
if [ "$EUID" -ne 0 ]; then
  echo "Please run as root (use sudo)"
  exit
fi

echo "============================================================"
echo " Light.Bill FreeRADIUS + rlm_rest Installation"
echo "============================================================"

# 1. Ask for API Endpoint
read -p "Enter Light.Bill API Base URL (e.g., https://billing.yourdomain.com/api/radius): " API_URL

if [ -z "$API_URL" ]; then
    echo "API URL cannot be empty. Exiting."
    exit 1
fi

# Secrets: the REST password must match RADIUS_API_SECRET in Light.Bill's
# environment; the RADIUS shared secret must match the routers' RADIUS config.
API_SECRET="$(openssl rand -hex 24)"
API_BASIC="$(printf 'radius:%s' "$API_SECRET" | base64 -w0)"
RADIUS_SHARED_SECRET="$(openssl rand -hex 16)"
read -p "Router subnet allowed to send RADIUS requests (e.g. 10.0.0.0/8) [0.0.0.0/0]: " ROUTER_SUBNET
ROUTER_SUBNET="${ROUTER_SUBNET:-0.0.0.0/0}"

# 2. Update and Install FreeRADIUS and utils
echo "-> Updating package lists..."
apt-get update -y

echo "-> Installing FreeRADIUS and REST module..."
apt-get install -y freeradius freeradius-utils freeradius-rest

# 3. Enable rlm_rest module
echo "-> Configuring rlm_rest..."
cd /etc/freeradius/3.0/mods-available

# Backup original rest file
if [ ! -f rest.orig ]; then
    cp rest rest.orig
fi

# Create new rest config
cat > rest <<EOF
rest {
    connect_uri = "${API_URL}"

    # Use JSON for encoding attributes
    body = 'json'

    # Authentication request. rlm_rest would log in here with the subscriber's
    # own name and password, so the API secret is sent as a header instead
    # (see the authorize section of the virtual server).
    authenticate {
        uri = "\${..connect_uri}/auth"
        method = 'post'
        body = 'json'
        auth = 'none'
    }

    # Accounting request
    accounting {
        uri = "\${..connect_uri}/acct"
        method = 'post'
        body = 'json'
        auth = 'basic'
        username = 'radius'
        password = '${API_SECRET}'
        require_auth = yes
    }
}
EOF

# Link to mods-enabled
ln -sf /etc/freeradius/3.0/mods-available/rest /etc/freeradius/3.0/mods-enabled/rest

# 4. Configure Virtual Server (default)
echo "-> Updating default virtual server to use REST..."
cd /etc/freeradius/3.0/sites-available

if [ ! -f default.orig ]; then
    cp default default.orig
fi

# We will inject 'rest' into authorize, authenticate, and accounting sections
# A simple sed script or rewriting might be too complex for a generalized script,
# so we will use a streamlined default config or instruct the user.
# For simplicity, we create a lightbill-rest site

cat > lightbill-rest <<EOF
server default {
    listen {
        type = auth
        ipaddr = *
        port = 0
        limit {
            max_connections = 16
            lifetime = 0
            idle_timeout = 30
        }
    }

    listen {
        type = acct
        ipaddr = *
        port = 0
        limit {
            max_pps = 0
        }
    }

    authorize {
        # Light.Bill checks the password itself, so it needs the password as
        # the router sent it: PAP only (no CHAP / MS-CHAP).
        if (User-Password) {
            update control {
                Auth-Type := rest
                REST-HTTP-Header := "Authorization: Basic ${API_BASIC}"
            }
        }
        else {
            reject
        }
    }

    authenticate {
        Auth-Type rest {
            rest
            # rlm_rest answers "updated" when the reply carries attributes
            # (speed, isolation pool), which alone does not count as accepted.
            if (updated) {
                ok
            }
        }
    }

    accounting {
        rest
    }
}
EOF

# Disable default and inner-tunnel, enable lightbill-rest
rm -f /etc/freeradius/3.0/sites-enabled/default
rm -f /etc/freeradius/3.0/sites-enabled/inner-tunnel
# EAP (Wi-Fi 802.1X) needs the sites removed above; FreeRADIUS does not start
# with it enabled.
rm -f /etc/freeradius/3.0/mods-enabled/eap
ln -sf /etc/freeradius/3.0/sites-available/lightbill-rest /etc/freeradius/3.0/sites-enabled/lightbill-rest

# 5. Setup Clients (MikroTik routers)
echo "-> Configuring clients.conf..."
cd /etc/freeradius/3.0

if [ ! -f clients.conf.orig ]; then
    cp clients.conf clients.conf.orig
fi

# Routers (NAS) allowed to talk to this RADIUS server, with a random shared
# secret. Restrict ROUTER_SUBNET to your routers' addresses where possible.
cat > clients.conf <<EOF
client lightbill_routers {
    ipaddr = ${ROUTER_SUBNET}
    secret = ${RADIUS_SHARED_SECRET}
    require_message_authenticator = no
}
EOF
chgrp freerad clients.conf mods-available/rest sites-available/lightbill-rest
chmod 640 clients.conf mods-available/rest sites-available/lightbill-rest

# 6. Restart Service
echo "-> Restarting FreeRADIUS service..."
systemctl restart freeradius
systemctl enable freeradius

echo "============================================================"
echo " Installation Complete!"
echo " FreeRADIUS is now listening on UDP 1812 and 1813."
echo " Incoming requests will be forwarded to: ${API_URL}"
echo ""
echo " 1) Set in Light.Bill's environment and restart the app:"
echo "      RADIUS_API_SECRET=${API_SECRET}"
echo "      RADIUS_ALLOWED_IPS=<this server's IP as seen by Light.Bill>"
echo " 2) Set this RADIUS secret on every MikroTik router:"
echo "      ${RADIUS_SHARED_SECRET}"
echo " 3) On every router, let the PPPoE server use PAP only:"
echo "      /interface pppoe-server server set [find] authentication=pap"
echo " Store both values somewhere safe; they are not shown again."
echo "============================================================"
